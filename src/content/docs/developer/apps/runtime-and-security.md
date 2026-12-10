---
title: Runtime, Storage & Cross-App Proxy
description: Stateless container isolation, isolated PostgreSQL schemas, app-owned object storage (storage:app), public app pages (/p/<appId>), App Gateway hardening, and cross-app integrations.
---

When an administrator installs an app, FynnCloud's orchestrator (**FynnCloud AIO** or the Docker socket proxy) starts a **stateless, least-privilege OCI container** and routes all browser and server traffic through the **App Gateway** (`/api/apps/:appId/proxy/**`).

## Stateless Container Isolation & Runtime Hardening

Every managed app container runs with strict defaults:

- **Stateless by design (no persistent container volumes):** Containers do not receive persistent host volumes. Store structured data in your isolated PostgreSQL schema (`runtime.database: true`), user-quota blobs via [Hidden App Attachments](/developer/files/access-and-grants/#4-hidden-app-attachments-filesattachments) (`files:attachments`), app-owned non-user assets via [App-Owned Object Storage](#app-owned-object-storage-storageapp) (`storage:app`), and short-lived temporary files in `/tmp`.
- **Isolated apps network:** Installed apps attach to `fynncloud-apps-network` (`internal: true` by default in AIO, blocking outbound internet and cloud metadata egress), able to reach `fynncloud-server` and `fynncloud-db` (with per-app schema/role isolation) — never Redis or external networks.
- **Read-only root filesystem:** Enabled by default (`runtime.read_only_rootfs: true`), with writable `tmpfs` mounts on `/tmp` (`64 MB`) and `/run` (`16 MB`).
- **Dropped capabilities & non-root UID:** `cap_drop: [ALL]`, `no-new-privileges:true`, `Privileged: false`, `IpcMode: "private"`, `PidsLimit: 512`, and non-zero UID/GID (`65532:65532` by default in AIO).
- **Resource clamps:** Memory and CPU from `runtime.resources` are clamped server-side (`64 MiB`–`4 GiB` / `0.1`–`4.0` CPU in AIO; `64 MiB`–`8 GiB` / `0.1`–`8.0` CPU via socket proxy).
- **Healthcheck readiness:** FynnCloud probes `GET <runtime.healthcheck_path>` (default `/health`) with a **`1500ms` timeout**, caches results for **`15 seconds`**, and treats any HTTP status **`< 500`** as healthy. Unhealthy or stopped apps are hidden from users.

### Isolated PostgreSQL Schema (`runtime.database: true`)

When `runtime.database` is `true`:
- FynnCloud provisions a dedicated schema `app_<id_with_underscores>` and login role `app_<id_with_underscores>_user` (`NOSUPERUSER`, connection limit `20`, no access to `public`).
- `DATABASE_URL` includes `?options=-csearch_path%3Dapp_<id>`, so unqualified `CREATE TABLE` / `SELECT` statements automatically target your schema.
- AIO's `BackupManager` snapshots all `app_*` schemas and roles automatically inside encrypted restic backups.
- Uninstalling with `purge_data=true` drops the schema and role (`CASCADE`).

### Injected Environment Variables

FynnCloud injects these environment variables into every managed app container. Manifest `runtime.env` entries **cannot** override them (or any `FYNNCLOUD_*`, `LD_*`, `NODE_OPTIONS`, `HTTP_PROXY`, `PATH`, etc.):

| Variable | Always Present? | Description |
| :--- | :---: | :--- |
| `PORT` | Yes | Internal HTTP listen port matching `runtime.port` (default `8080`) |
| `FYNNCLOUD_API_URL` | Yes | Internal HTTP base URL to `fynncloud-server` (e.g. `http://fynncloud-server:8080`) |
| `FYNNCLOUD_APP_ID` | Yes | Your app's manifest `id` |
| `FYNNCLOUD_APP_SECRET` | Yes | Cryptographically random 64-char hex secret (authenticates App-Secret API calls, webhook HMAC signatures, and Gateway HMAC identity proofs) |
| `DATABASE_URL` | When `runtime.database: true` | Provisioned isolated PostgreSQL connection string locked to your app's schema |

---

## App-Owned Object Storage (`storage:app`)

When an app needs to store shared **non-user** binary assets (such as channel icons, shared logos, or templates) that do not belong to a single user's Drive quota, declare **`storage:app`** in `manifest.json` and call Core's backend-to-backend object storage API on **`FYNNCLOUD_API_URL`** using `X-FynnCloud-App-ID` + `X-FynnCloud-App-Secret` (exempt from `.api` rate limiting).

Objects are isolated per app under `_system/apps/<appID>/objects/<shard>/<storageID>` on the instance's configured storage provider (local disk or S3), completely separate from user Drive quotas, and are purged automatically on uninstall when `purge_data=true`.

### Endpoints

| Method | Path | Query Params | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/apps/storage` | `?prefix=<keyPrefix>` | List objects owned by this app plus `{ usedBytes, objectCount, quotaBytes, maxObjectBytes, objects }` |
| `PUT` | `/api/apps/storage/**` | `?process=avatar` *(optional)* | Stream an object into app storage (upserts atomically and deletes the replaced blob). Returns `{ key, contentType, sizeBytes, etag, createdAt, updatedAt }` |
| `GET` | `/api/apps/storage/**` | — | Stream the stored object with `Content-Type`, quoted `ETag` (supports `If-None-Match` → `304 Not Modified`), `Range`, and `X-Content-Type-Options: nosniff` |
| `DELETE` | `/api/apps/storage/**` | — | Idempotently delete the object and its metadata (`204 No Content`) |

### Key Rules, Avatar Normalization & Quotas

- **Object keys:** 1–8 `/`-separated segments, max **256 characters** total. Every segment must match `[A-Za-z0-9_.-]` (`.` and `..` are rejected with `400`).
- **Avatar normalization (`?process=avatar`):** Accepts up to **5 MB** of JPEG, PNG, WebP, or GIF, strips EXIF metadata, and crops/resizes to a square **256×256** image with alpha transparency preserved (`image/webp` via `vipsthumbnail` on Linux, or `image/png` via `sips` on macOS). Corrupt or unsupported payloads return `422 Unprocessable Entity`.
- **Content-Type safety:** Active web content types (`text/html`, `application/xhtml+xml`, `image/svg+xml`) are automatically downgraded to `application/octet-stream`, and `GET` always sets `X-Content-Type-Options: nosniff`.
- **Size & quota caps:**
  - Single object cap: **`50 MB`** default (`APP_STORAGE_MAX_OBJECT_BYTES`) → returns **`413 Payload Too Large`**.
  - Per-app total quota: **`1 GB`** default (`APP_STORAGE_MAX_BYTES_PER_APP`) → returns **`507 Insufficient Storage`**.
  - Administrators can inspect live usage and override any app's quota in **Admin → Apps** or via `PATCH /api/admin/apps/:appId/storage-quota` with `{ "storage_quota_bytes": null | 0 | <bytes> }` (`null` = instance default, `0` = unlimited, `> 0` = custom cap in bytes).

---

## Gateway Proxy Behavior & Header Hardening

The App Gateway (`/api/apps/:appId/proxy/**`) supports **14 HTTP methods** (`GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, plus WebDAV `PROPFIND`, `PROPPATCH`, `MKCOL`, `COPY`, `MOVE`, `LOCK`, `UNLOCK`), WebSocket upgrades, streaming uploads/downloads, and long-lived SSE streams with a **30-minute timeout** and a **128-connection** soft pool per host (`redirectConfiguration = .disallow`).

### Anonymous vs. Authenticated Access

| Request Type | Allowed Without Credentials? | Why |
| :--- | :---: | :--- |
| `GET` / `HEAD` outside `/api/**` (when `ui` is declared) | **Yes** | Sandboxed opaque-origin iframes cannot send cookies or `Authorization` when loading their HTML/JS/CSS shell. **Always place backend data routes under `/api/**`.** |
| `/api/**`, any non-`GET`/`HEAD` request, or headless apps (`ui` omitted) | **No (`401`)** | Requires a user session or `Authorization: Bearer <AppAccessToken>`. |
| Paths matching `gateway.public_paths` | **Yes** | Forwarded anonymously for headless protocol apps (like WebDAV) or public guest APIs on UI apps (e.g. `["/api/public/**"]`). |

### Public App Pages (`/p/<appId>/<subroute>`)

To serve anonymous browser pages (such as guest join links or public booking/form pages) inside FynnCloud's top header shell at **`/p/<appId>/<subroute>`**, opt in explicitly in `manifest.json`:

```json
{
  "ui": {
    "app_switcher": true,
    "entrypoint": "/",
    "public_pages": true
  },
  "gateway": {
    "public_paths": ["/api/public/**"]
  }
}
```

How the host renders `/p/<appId>/<subroute>`:

1. The web shell queries **`GET /api/apps/:appId/public`**, which returns `{ appIdentifier, name, entrypoint, category, supportsMedia }` only when the app is active, runnable, and declares **`ui.public_pages: true`** (returning `404` otherwise — so headless apps like WebDAV and apps that only expose `gateway.public_paths` like `.ics` feeds never accidentally expose `/p/` pages).
2. The host loads your app in a sandboxed iframe at `/api/apps/<appId>/proxy<entrypoint>?publicSubroute=<subroute>` (preserving any original query parameters) and sends `fynncloud:init` with **`publicMode: true`**, `subroute`, `hostOrigin`, `apiBase`, `theme`, `primaryColor`, and `locale` — with **no user token** (`token: null`, `user: null`).
3. If your app declares **`media:capture`** in `permissions`, `supportsMedia` is `true` and the public host shell enables the host WebRTC media capture relay so anonymous guests can join audio/video calls cleanly.
4. Scoped `fynncloud.storage` works in public mode (namespaced separately under `fynncloud_public_app:<appId>:`, max **30 keys**, **16 KB** per value) so guest preferences or session tokens survive page reloads, and `fynncloud.fetch('/api/public/...')` resolves onto your app proxy without attempting user-token refresh.

### Path Sanitization & Response Filtering

- **Traversal rejection:** Segments decoding (even double-encoded `%252e%252e`) to `.`, `..`, `/`, `\`, or NUL are rejected with `400 Bad Request` so gateway policy and your app router always see identical paths.
- **Credential & header filtering:** Inbound requests strip `Cookie`, main user-session `Authorization`, any client-supplied `X-FynnCloud-*` headers, and `token`/`accessToken` query params. Outbound responses strip `Set-Cookie`, `Set-Cookie2`, and all `Access-Control-*` headers.
- **Mandatory sandbox CSP:** Every proxied response enforces `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups allow-downloads allow-modals` (intentionally omitting `allow-same-origin` so the app always executes in an opaque `null` origin, and omitting `frame-ancestors` so apps like draw.io can embed sub-iframes from their own proxy subpath).
- **Gateway identity proofs:** Always verify `X-FynnCloud-Gateway-Signature` before trusting `X-FynnCloud-User-ID` or `X-FynnCloud-Caller-App` — see [Authentication & Tokens](/developer/apps/authentication/#5-verifying-gateway-hmac-sha256-identity-signatures).

---

## Cross-App Communication (`integrations`)

Apps can call other installed FynnCloud apps safely without sharing secrets or opening lateral network access by declaring them under **`integrations`** in `manifest.json`:

```json
"integrations": [
  { "app": "calendar", "version": ">=1.0.0 <2.0.0", "optional": true, "access": "write" }
]
```

### 1. From an App Frontend (`@fynncloud/app-bridge`)

```ts
const cal = fynncloud.getIntegration('calendar');
if (cal?.available) {
  const res = await fynncloud.fetchApp('calendar', '/api/events?range=week');
  const events = await res.json();
}
```

### 2. From an App Backend (Server-to-Server)

Send the request to `${FYNNCLOUD_API_URL}/api/apps/<targetAppId>/proxy/<path>` with:
- `X-FynnCloud-App-ID: <your-app-id>`
- `X-FynnCloud-App-Secret: <your-FYNNCLOUD_APP_SECRET>`
- `X-FynnCloud-User-ID: <acting-user-uuid>`

### What the Gateway Enforces & Injects

1. Verifies the calling app declared `targetAppId` in `integrations`, that the installed target version satisfies `version`, and that `access: "read"` blocks non-`GET`/`HEAD`/`OPTIONS` methods.
2. Mints a fresh **60-second target-scoped `AppAccessToken`** for the target app (carrying its non-file permissions) and attaches it as `Authorization: Bearer <targetToken>`.
3. Sets `X-FynnCloud-Caller-App: <callerAppId>` and signs the request with the **target app's** `FYNNCLOUD_APP_SECRET` via `X-FynnCloud-Gateway-Signature`.
4. Returns `403` / `404` / `503` cleanly if the integration is unauthorized, uninstalled, or unhealthy.

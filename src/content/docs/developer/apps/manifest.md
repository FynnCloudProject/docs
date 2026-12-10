---
title: Manifest Reference
description: Complete schema reference for app-manifest-v1.json and AppManifestValidator server-side rules.
---

Every FynnCloud app is described by a `manifest.json` validated against [`https://apps.fynncloud.ch/schemas/app-manifest-v1.json`](https://apps.fynncloud.ch/schemas/app-manifest-v1.json) (JSON Schema Draft 2020-12, strict `additionalProperties: false`) and enforced server-side by `AppManifestValidator`.

## Quick Examples by App Archetype

### Standalone Web App (with Database & Cross-App Integration)

```json
{
  "$schema": "https://apps.fynncloud.ch/schemas/app-manifest-v1.json",
  "manifest_version": 1,
  "id": "calendar",
  "name": "Calendar",
  "version": "1.0.0",
  "description": "Shared team & personal calendars with recurring events and .ics import/export.",
  "author": "FynnCloud",
  "category": "productivity",
  "icon": "heroicons:calendar-days-solid",
  "compatibility": {
    "fynncloud": ">=1.0.0 <2.0.0"
  },
  "runtime": {
    "image": "ghcr.io/fynncloudproject/app-calendar:1.0.0",
    "port": 8080,
    "architectures": ["amd64", "arm64"],
    "resources": { "memory": "256MB", "cpu": 0.5 },
    "healthcheck_path": "/health",
    "database": true
  },
  "ui": {
    "app_switcher": true,
    "entrypoint": "/"
  },
  "hooks": {
    "file_actions": [
      {
        "id": "open-in-calendar",
        "label": "Open in Calendar",
        "extensions": ["ics"],
        "icon": "heroicons:calendar-days-solid",
        "mode": "navigate",
        "role": "open",
        "target": "/import"
      }
    ]
  },
  "permissions": ["user:read", "groups:read", "users:events", "notifications:send", "realtime:push"],
  "integrations": [
    { "app": "talk", "version": ">=1.0.0 <2.0.0", "optional": true, "access": "write" }
  ],
  "webhooks": {
    "endpoint": "/api/events/webhook",
    "events": ["user.created", "user.updated", "user.deleted", "group.member_added", "group.member_removed"]
  }
}
```

### Headless Background File Action (No `ui`)

```json
{
  "$schema": "https://apps.fynncloud.ch/schemas/app-manifest-v1.json",
  "manifest_version": 1,
  "id": "zipper",
  "name": "Zipper",
  "version": "1.0.3",
  "description": "Create standard ZIP archives directly from your file context menu.",
  "author": "FynnCloud",
  "category": "utilities",
  "compatibility": { "fynncloud": ">=1.0.0 <2.0.0" },
  "runtime": {
    "image": "ghcr.io/fynncloudproject/app-zipper:1.0.3",
    "resources": { "memory": "128MB", "cpu": 0.5 }
  },
  "hooks": {
    "file_actions": [
      {
        "id": "zip-files",
        "label": "Compress to ZIP",
        "extensions": ["*"],
        "icon": "lucide:file-archive",
        "mode": "background",
        "destination": "folder",
        "target": "/api/zip"
      }
    ]
  },
  "permissions": ["files:selected:read", "files:selected:write"]
}
```

---

## Top-Level Structure

All keys use `snake_case`. Unknown keys are rejected by the JSON Schema.

| Field | Required | Type & Constraints | Purpose |
| :--- | :---: | :--- | :--- |
| `$schema` | No | `string` | IDE autocompletion URI (`https://apps.fynncloud.ch/schemas/app-manifest-v1.json`) |
| `manifest_version` | **Yes** | `1` *(integer constant)* | Schema version — server rejects anything other than `1` with `422` |
| `id` | **Yes** | `string` (`^[a-z0-9]+(-[a-z0-9]+)*$`, 2–32 chars) | Unique kebab-case ID used for proxy URLs, container names, and Postgres schema names |
| `name` | **Yes** | `string` (2–64 chars) | Display name in App Store and workspace |
| `version` | **Yes** | `string` (strict SemVer) | Release version (e.g. `1.2.0`) |
| `category` | **Yes** | `enum` | `productivity`, `collaboration`, `office`, `media`, `ai`, `utilities`, `security`, `system`, `developer` |
| `compatibility` | **Yes** | `{ fynncloud: string }` | Supported FynnCloud Server SemVer range |
| `description` | No | `string` (max 280 chars) | Concise one-line store summary |
| `author` | No | `string` | Developer or organization name |
| `icon` | No | `string` (`^[a-z0-9-]+:[a-z0-9-]+$`) | Optional Iconify fallback; primary vector icon is loaded from `icon.svg` |
| `gallery` | No | `string[]` (max 10, unique) | Optional ordered list of filenames inside `gallery/` (defaults to all images sorted naturally) |
| `runtime` | Catalog: **Yes** | `object` | Stateless OCI container image, port, resources, healthcheck, env, user, and PostgreSQL provisioning |
| `ui` | No | `{ app_switcher?, entrypoint?, public_pages? }` | Present for web UI apps; **omit entirely for headless apps** |
| `hooks` | No | `{ file_actions?, new_file? }` | Context-menu actions and **+ New** menu entries in Files |
| `permissions` | No | `string[]` (unique) | Requested capability scopes (from the exact 15 scopes) |
| `integrations` | No | `object[]` (max 20) | Other FynnCloud apps your app calls via the cross-app proxy |
| `webhooks` | No | `{ endpoint?, events }` | HMAC-SHA256 signed system webhook subscriptions |
| `gateway` | No | `{ public_paths? }` | Prefix allowlist for unauthenticated proxy routes |
| `native` | No | `{ oauth?, push? }` | OAuth 2.0 PKCE callbacks and optional custom push relays for native companion apps |

---

## `compatibility`

```json
"compatibility": {
  "fynncloud": ">=1.0.0 <2.0.0"
}
```

- Space-separated comparators using `>=`, `>`, `<=`, `<`, or `=` (no `^`, `~`, or `||`).
- FynnCloud refuses to install or serve an app whose range excludes the running server version unless an administrator explicitly force-enables it.

---

## `runtime` — Stateless Container & Database

FynnCloud runs every app container **statelessly** with a read-only root filesystem (`/tmp` and `/run` are writable `tmpfs` mounts). Persistent container volumes are not supported; enable `runtime.database` for PostgreSQL, `files:attachments` for user-quota blobs, or `storage:app` for app-owned non-user assets.

| Field | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `image` | **Yes** | — | OCI image reference with explicit version tag or `@sha256:` digest. **`:latest` and untagged images are rejected.** |
| `port` | No | `8080` | Internal HTTP port (`1..65535`). Injected as `PORT`. |
| `architectures` | No | `["amd64", "arm64"]` | Supported CPU architectures (`amd64`, `arm64`, `arm/v7`). |
| `resources.memory` | No | `"256MB"` | Memory limit (clamped server-side: `64 MiB` – `4 GiB` in AIO / `8 GiB` via socket proxy). |
| `resources.cpu` | No | `0.5` | CPU core limit (clamped server-side: `0.1` – `4.0` in AIO / `8.0` via socket proxy). |
| `healthcheck_path` | No | `"/health"` | HTTP `GET` path probed for container readiness (must start with `/`, no `..` or `?`). |
| `read_only_rootfs` | No | `true` | Keeps container rootfs read-only (`/tmp` `64m` and `/run` `16m` stay writable `tmpfs`). |
| `user` | No | `65532:65532` *(AIO)* | Optional numeric `uid[:gid]`. **UID `0` and GID `0` are forbidden.** |
| `env` | No | `{}` | Default non-secret environment variables (`^[A-Za-z_][A-Za-z0-9_]{0,127}$`). Cannot override `FYNNCLOUD_*` or reserved runtime variables. |
| `database` | No | `false` | When `true`, FynnCloud auto-provisions an isolated PostgreSQL schema & role and injects `DATABASE_URL`. |

---

## `ui` — Web Workspace Presence

**Omit `ui` completely** for headless services (like WebDAV or Zipper) — omitting `ui` tells the gateway not to serve static routes anonymously and hides the app from the App Switcher rail.

When `ui` is present, your app renders inside a sandboxed full-canvas `<iframe>` beside FynnCloud's left `AppRail` (apps render their own internal navigation/sidebars inside the iframe):

| Field | Default | Description |
| :--- | :--- | :--- |
| `ui.app_switcher` | `true` | Show the app's icon in FynnCloud's left App Switcher rail. Set `false` for file-hook / modal-only editors like draw.io. |
| `ui.entrypoint` | `"/"` | Initial subpath loaded inside the app iframe (e.g. `"/web"`). Must start with `/`. |
| `ui.public_pages` | `false` | Set `true` to expose anonymous [Public App Pages](/developer/apps/runtime-and-security/#public-app-pages-pappidsubroute) at `/p/<id>/<subroute>` inside FynnCloud's header shell (loading your iframe with `publicMode: true` and no user token). Pair with `gateway.public_paths` for any guest backend APIs your public pages call. |

---

## `hooks` — Files Browser Integrations

Works for both UI apps and headless apps (e.g. Zipper's background ZIP action).

### `hooks.file_actions[]`

Registers right-click context menu items (and primary click handlers) in the Files browser:

| Field | Required | Values / Notes |
| :--- | :---: | :--- |
| `id`, `label`, `icon`, `target` | **Yes** | Action ID, menu label, Iconify icon, and app route (UI subpath or backend `POST` path starting with `/`) |
| `extensions` | **Yes** | Lowercase extensions without leading dots (e.g. `["drawio", "xml"]`) or `["*"]` for all files/folders |
| `mode` | No | `"navigate"` (full app view), `"modal"` (overlay iframe editor), or `"background"` (direct backend `POST`; default when `ui` is omitted) |
| `role` | No | `"action"` *(default)* or `"open"` (primary click handler, promoted to **Open** at top of menu, and required for public share-link modals) |
| `destination` | No | `"folder"` — prompts the user with **Choose where to save** before running; confines `files:selected:write` to that folder |

### `hooks.new_file[]`

Registers entries in the Files toolbar **+ New** menu (e.g. draw.io's **Diagram**):
- Required: `id`, `label`, `icon`.
- Optional: `extension` (without dot), `default_filename` (e.g. `"Untitled Diagram.drawio"`), `target` (default `"/"`), `mode` (`"modal"` default or `"navigate"`).

---

## `permissions` — Capability Scopes

Any unique subset of FynnCloud's **15** capability scopes (unknown strings fail with `422`):

- **Files & Storage:** `files:all:read`, `files:all:write`, `files:selected:read`, `files:selected:write`, `files:attachments`, `files:grants`, `storage:app`
- **User, Directory & Events:** `user:read`, `groups:read`, `users:events`, `presence:write`
- **Notifications, Realtime, Calls & Media:** `notifications:send`, `realtime:push`, `rtc:rooms`, `media:capture`

See [Permissions & API Allowlist](/developer/apps/permissions/) for exact route rules and the `409` upgrade consent gate.

---

## `integrations` — Cross-App Proxy Access

Declares other installed FynnCloud apps your app is allowed to call through `/api/apps/:targetId/proxy/**` (via `fynncloud.fetchApp()` or server-to-server proxy):

```json
"integrations": [
  {
    "app": "calendar",
    "version": ">=1.0.0 <2.0.0",
    "optional": true,
    "access": "read"
  }
]
```

- Up to **20** unique entries (an app cannot declare itself).
- `access`: `"read"` *(default — `GET`/`HEAD`/`OPTIONS` only)* or `"write"` *(all proxied methods)*.
- `optional`: `true` *(default)* or `false`.
- **Upgrade consent gate:** Adding a target app, changing its version range, or escalating `access` from `"read"` to `"write"` during an update triggers **`409 Conflict`** requiring explicit administrator approval.

---

## `webhooks` — Signed System Events

```json
"webhooks": {
  "endpoint": "/api/events/webhook",
  "events": ["user.created", "user.updated", "user.deleted", "group.member_added", "group.member_removed"]
}
```

- `endpoint`: `POST` path on your container (defaults to `"/api/events/webhook"`).
- `events`: Non-empty list from the 13 supported system events (`file.created`, `file.updated`, `file.restored`, `file.deleted`, `file.shared`, `file.unshared`, `file.favorited`, `file.unfavorited`, `user.created`, `user.updated`, `user.deleted`, `group.member_added`, `group.member_removed`).
- `file.*` events also require `files:all:read`; `user.*` and `group.*` events also require `users:events`. Targeted app-owned events (`notification.action` and `access_scope.grant_revoked`) are delivered automatically to your webhook endpoint (`webhooks.endpoint` or `/api/events/webhook`) without needing to list them in `webhooks.events`. See [Webhooks & Host Realtime](/developer/apps/webhooks-and-realtime/).

---

## `gateway` & `native`

### `gateway.public_paths`

Up to **20** path prefixes (`^/[^?]*$`, max 200 chars; optional trailing `/*` or `/**`) forwarded without FynnCloud credentials — used by headless protocol servers that authenticate clients themselves (e.g. WebDAV with HTTP Basic auth), public feeds (e.g. `.ics` subscriptions), and guest backend APIs called by public pages. For apps with `ui`, `GET`/`HEAD` requests outside `/api/**` are already served anonymously. Declaring `gateway.public_paths` alone does **not** expose `/p/<id>/<subroute>` browser pages — set `ui.public_pages: true` to opt into [Public App Pages](/developer/apps/runtime-and-security/#public-app-pages-pappidsubroute).

**UI app with anonymous guest pages (`/p/<id>/<subroute>`) & guest APIs (e.g. Talk):**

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

**Public feed only (no `/p/<id>` browser UI, e.g. Calendar `.ics` subscriptions):**

```json
{
  "ui": {
    "app_switcher": true,
    "entrypoint": "/"
  },
  "gateway": {
    "public_paths": ["/api/public/ics/**"]
  }
}
```

**Headless protocol server (no `ui`, e.g. WebDAV with HTTP Basic auth):**

```json
{
  "gateway": {
    "public_paths": ["/"]
  }
}
```

### `native.oauth.redirect_uris`

1–10 unique OAuth 2.0 PKCE callback URIs (max 512 chars) for native mobile or desktop companion clients (`client_id`: `app:<id>` or `app:<id>:<variant>`):

```json
{
  "native": {
    "oauth": {
      "redirect_uris": [
        "fynncloud-talk://auth",
        "http://127.0.0.1/callback"
      ]
    }
  }
}
```

- Custom native schemes (e.g. `fynncloud-talk://auth`) — reserved/dangerous schemes (`fynncloud:`, `javascript:`, `data:`, `file:`, non-loopback `http:`) are rejected.
- `https://` URLs.
- RFC 8252 loopback URLs (`http://127.0.0.1/...`, `http://[::1]/...`, `http://localhost/...`) with dynamic port matching.

### `native.push.gateways`

Optional 1–5 unique public `https://` PushRelay URLs (requires `notifications:send`). **Omit `native.push` to use the host's default core push gateway automatically** — only declare `native.push.gateways` when your native companion app operates its own APNs/FCM push relay:

```json
{
  "permissions": ["notifications:send", "rtc:rooms"],
  "native": {
    "oauth": {
      "redirect_uris": ["fynncloud-talk://auth"]
    },
    "push": {
      "gateways": ["https://push.fynncloud.ch/v1/push"]
    }
  }
}
```

:::note[iOS PushKit VoIP]
No separate manifest flag or `push:voip` scope is required. iOS `apns-voip` registration is automatically permitted when an app declares both **`notifications:send`** and **`rtc:rooms`** in `permissions`.
:::

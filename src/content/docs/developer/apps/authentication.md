---
title: Authentication & Tokens
description: Which credential to use where — iframe AppAccessToken JWTs, App-Secret auth, App Passwords, native OAuth 2.0 PKCE, and Gateway HMAC-SHA256 verification.
---

FynnCloud enforces strict separation between **browser UI code** (running in an opaque-origin iframe) and **your container backend** (running on the internal apps network).

## Quick Guide: Which Credential Do I Use?

| Calling from… | Calling… | Credential to use |
| :--- | :--- | :--- |
| **App Frontend (iframe)** | Your own container (`/api/**`) | `fynncloud.fetch('/api/...')` *(automatically attaches `Authorization: Bearer <AppAccessToken>`)* |
| **App Frontend (iframe)** | FynnCloud Core API (files, user, presence) | ``fynncloud.fetch(`${fynncloud.context.apiBase}/api/...`)`` *(same `AppAccessToken`)* |
| **App Frontend (iframe)** | Another FynnCloud app | `fynncloud.fetchApp('calendar', '/api/...')` *(requires `integrations` entry)* |
| **App Backend (container)** | FynnCloud Core on `FYNNCLOUD_API_URL` (user-delegated) | Forward the incoming `Authorization: Bearer <AppAccessToken>` |
| **App Backend (container)** | FynnCloud Core on `FYNNCLOUD_API_URL` (server-to-server) | `X-FynnCloud-App-ID` + `X-FynnCloud-App-Secret` |
| **Headless Protocol Client** | Your container (`gateway.public_paths`) | Client sends HTTP Basic (`username` + `fc_app_*`) → exchange at `POST /api/auth/app-passwords/verify` |
| **Native Companion App** | FynnCloud Core / your app proxy | OAuth 2.0 PKCE (`client_id=app:<id>[:<variant>]`) → grant-bound `AppAccessToken` + 30-day refresh token |

For which endpoints each credential may access, see [Permissions & API Allowlist](/developer/apps/permissions/).

---

## 1. Web Iframe `AppAccessToken` (Scoped User JWT)

When a user opens your app in the FynnCloud web UI (or triggers a file action), the host mints a 15-minute HS256 **`AppAccessToken`** JWT via `POST /api/apps/:appId/token` (returning `{ "token": "...", "expires_in": 900 }`) and delivers it through [`@fynncloud/app-bridge`](/developer/apps/app-bridge/).

### JWT Claims Structure

| Claim | Type | Description |
| :--- | :--- | :--- |
| `typ` | `"fynncloud-app"` | Discriminator preventing confusion with User or Upload JWTs |
| `userID` | `UUID` | Acting user ID (or share owner ID for anonymous collaborative shares) |
| `appID` | `string` | Manifest `id` of the receiving app |
| `scopes` | `string[]` | Granted subset of the app's declared `permissions` |
| `fileIDs` | `UUID[]?` | Confines `files:selected:read` / `files:selected:write` to explicitly chosen file/folder IDs |
| `destination` | `{ folderID: UUID? }?` | Confines file creation (`destination: "folder"`) to a single user-picked folder (`null` = Drive root) |
| `allowedTargetApps` | `string[]?` | Target app IDs authorized by `integrations` for cross-app proxy calls |
| `shareLinkID` | `UUID?` | Present on anonymous public share links (blocks user, directory, presence, activity, grant, and cross-app endpoints) |
| `grantID` | `UUID?` | Backing OAuth grant UUID (checked live against Redis `grant:revoked:{grantID}` tombstones) |
| `appPasswordID` | `UUID?` | Backing App-Specific Password UUID (when exchanged via `/api/auth/app-passwords/verify`) |
| `iat` / `exp` | `int` | Issued-at and expiration timestamps (refreshed proactively by the host via the `tokenRefresh` bridge event) |

:::caution[Never send App tokens via `?accessToken=` query parameters]
FynnCloud Server **strictly rejects** `?accessToken=` query parameters for User and App tokens (`401`). Always send `Authorization: Bearer <token>` (automatic with `fynncloud.fetch()`). Query-string tokens are accepted only for `ShareAccessToken` on `GET`/`HEAD` `/api/files/:id/download` and `/thumbnail`.
:::

---

## 2. Server-to-Server App-Secret Auth

When your container backend calls host services directly on **`FYNNCLOUD_API_URL`** (access scopes, attachment cleanup, app-owned `storage:app` objects, notifications, badges, presence, realtime publish, LiveKit RTC broker, directory/avatar/group-membership lookup, or server-to-server cross-app proxy), authenticate with:

```http
X-FynnCloud-App-ID: <FYNNCLOUD_APP_ID>
X-FynnCloud-App-Secret: <FYNNCLOUD_APP_SECRET>
```

FynnCloud verifies the SHA-256 secret hash in constant time and checks that your app is `active` and declared the required scope in `manifest.json`. See the full [App-Secret Endpoint Table](/developer/apps/permissions/#server-to-server-app-secret-endpoints).

---

## 3. App-Specific Password Verification (Headless Protocol Apps)

Headless protocol apps such as **WebDAV** (`gateway.public_paths: ["/"]`) accept HTTP Basic Auth (`username` + `fc_app_*`) from desktop clients and exchange them for a scoped 15-minute `AppAccessToken` via `POST ${FYNNCLOUD_API_URL}/api/auth/app-passwords/verify`:

```http
POST /api/auth/app-passwords/verify
X-FynnCloud-App-ID: webdav
X-FynnCloud-App-Secret: <FYNNCLOUD_APP_SECRET>
Content-Type: application/json

{
  "username": "alice",
  "password": "fc_app_..."
}
```

*(You may also pass `Authorization: Basic base64(username:fc_app_...)` instead of a JSON body, or supply `"app_secret"` inside the JSON body instead of the `X-FynnCloud-App-Secret` header. `X-FynnCloud-App-ID` is always read from the header or `?appId=` query parameter.)*

Response (`200 OK`):

```json
{
  "token": "<AppAccessToken JWT>",
  "expiresIn": 900
}
```

:::note[Field casing difference]
`POST /api/auth/app-passwords/verify` returns **`expiresIn`** (camelCase), whereas `POST /api/apps/:appId/token` returns **`expires_in`** (snake_case).
:::

---

## 4. Native Companion Apps (OAuth 2.0 + PKCE)

Native iOS, macOS, Android, or desktop companion apps (such as **FynnCloud Talk for Apple**) authenticate using OAuth 2.0 Authorization Code + PKCE (`S256`):

1. Declare allowed callback URIs under `native.oauth.redirect_uris` in `manifest.json` (e.g. `["fynncloud-talk://auth"]`).
2. Identify your native client as **`client_id=app:<appId>`** or **`client_id=app:<appId>:<variant>`** (e.g. `app:talk:ios`, `app:talk:desktop`).
3. Direct the system browser (`ASWebAuthenticationSession` / Custom Tabs) to `/auth/authorize` with `response_type=code`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, and `state`.
4. The user signs in (local, Passkey, TOTP, OIDC, or LDAP) and approves the app's declared permissions on the consent screen.
5. Exchange the code at `POST /api/auth/oauth/token` for:
   - A 15-minute grant-bound **`AppAccessToken`**
   - A **30-day rotating `AppRefreshToken`** (with a **30-second reuse grace window** so flaky mobile networks can safely retry timed-out refreshes)
6. On sign-out, call `POST /api/auth/logout` with the `AppAccessToken` to immediately revoke the grant (writing a 60s `grant:revoked:{grantID}` tombstone in Redis and closing active SSE streams).

---

## 5. Verifying Gateway HMAC-SHA256 Identity Signatures

On every authenticated request forwarded through `/api/apps/:appId/proxy/**`, FynnCloud Core strips any client-supplied `X-FynnCloud-*` headers, injects trusted identity headers, and signs them with your `FYNNCLOUD_APP_SECRET`:

| Header | Description |
| :--- | :--- |
| `X-FynnCloud-User-ID` | Authenticated FynnCloud user UUID (empty on anonymous static shell / `public_paths` requests) |
| `X-FynnCloud-Caller-App` | Caller's `appId` when invoked through the cross-app proxy (empty on direct user requests) |
| `X-FynnCloud-Gateway-Timestamp` | Unix timestamp (seconds) when the gateway signed the request |
| `X-FynnCloud-Gateway-Signature` | `sha256=<lowercase hex>` HMAC-SHA256 over the 5-line canonical payload |

### Canonical Signature Payload

```text
<timestamp>\n<METHOD>\n/<subpath>\n<userID>\n<callerAppID>
```

- `<METHOD>` is uppercase (e.g. `GET`, `POST`).
- `/<subpath>` is the normalized path forwarded to your app starting with `/` (without query string).
- `<userID>` and `<callerAppID>` are empty strings `""` when absent.

### Node.js / TypeScript Verification Middleware

Always verify `X-FynnCloud-Gateway-Signature` (with a ±300s timestamp window and constant-time comparison) before trusting `X-FynnCloud-User-ID` or `X-FynnCloud-Caller-App`:

```ts
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export function verifyFynnCloudGateway(req: IncomingMessage, appSecret: string): boolean {
  const ts = String(req.headers['x-fynncloud-gateway-timestamp'] ?? '');
  const sig = String(req.headers['x-fynncloud-gateway-signature'] ?? '');
  if (!ts || !sig.startsWith('sha256=')) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(age) || age > 300) return false;

  const url = new URL(req.url || '/', 'http://localhost');
  const userId = String(req.headers['x-fynncloud-user-id'] ?? '');
  const callerApp = String(req.headers['x-fynncloud-caller-app'] ?? '');

  const canonical = [
    ts,
    (req.method || 'GET').toUpperCase(),
    url.pathname,
    userId,
    callerApp,
  ].join('\n');

  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(canonical, 'utf8').digest('hex');

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

---
title: Authentication & Tokens
description: All four FynnCloud authentication flows — iframe AppAccessToken JWTs, server-to-server App Secret auth, App Passwords, native OAuth 2.0 PKCE, and Gateway HMAC-SHA256 verification.
---

FynnCloud uses four least-privilege authentication flows across web iframes, headless protocol servers, app backends, and native companion apps, plus HMAC-signed identity proofs on every gateway-proxied request.

For what each token is allowed to call, see [Permissions & API Allowlist](/developer/apps/permissions/).

## 1. Web Iframe `AppAccessToken` (Scoped User JWT)

When a user opens your app in the FynnCloud web UI (or invokes a modal/navigate file action), the host mints a short-lived **`AppAccessToken`** JWT via `POST /api/apps/:appId/token` and delivers it to [`@fynncloud/app-bridge`](/developer/apps/app-bridge/) (returning `{ token, expires_in }` — snake_case).

### JWT Claims Structure

| Claim | Type | Description |
| :--- | :--- | :--- |
| `sub` | `UUID` | Acting user ID (or share owner ID for anonymous collaborative shares) |
| `appId` | `string` | Manifest `id` of the receiving app |
| `scopes` | `string[]` | Granted subset of the app's declared `permissions` |
| `allowedFileIds` | `UUID[]?` | Confines `files:selected:read` / `files:selected:write` (and selected Drive grants) to specific file IDs |
| `allowedFolderIds` | `UUID[]?` | Confines file creation (`destination: "folder"` / `new_file`) to specific folder IDs |
| `allowedTargetApps` | `string[]?` | Target app IDs authorized by `compatibility.apps` for cross-app proxy calls |
| `shareLinkID` | `UUID?` | Present when launched from an anonymous public share link (blocks user, directory, presence, activity, grant, and cross-app endpoints) |
| `grantID` | `UUID?` | Backing OAuth grant UUID (checked against Redis `grant:revoked:{grantID}` tombstones) |
| `appPasswordID` | `UUID?` | Backing App-Specific Password UUID (when exchanged via WebDAV/protocol auth) |
| `exp` | `int` | Expiration timestamp (refreshed proactively by the host via the `tokenRefresh` bridge event) |

:::caution[Never accept `?accessToken=` query params for App tokens]
FynnCloud Server **strictly rejects** `?accessToken=` query parameters for User and App tokens (`401`). Always pass `Authorization: Bearer <token>` (automatic when using `fynncloud.fetch()`). Query-string tokens are permitted only for `ShareAccessToken` on `GET`/`HEAD` `/api/files/:id/download` and `/thumbnail`.
:::

---

## 2. Server-to-Server App Secret Auth

When your app container's backend calls host services directly on `FYNNCLOUD_INTERNAL_API_URL` (access scopes, attachment cleanup, notifications, badges, presence, realtime publish, LiveKit RTC broker, group membership lookup, or cross-app proxy), authenticate with:

```http
X-FynnCloud-App-ID: <FYNNCLOUD_APP_ID>
X-FynnCloud-App-Secret: <FYNNCLOUD_APP_SECRET>
```

FynnCloud compares SHA-256 digests in constant time and verifies that your app is `active` and declared the required scope in `manifest.json`. See the full [App-Secret Endpoint Table](/developer/apps/permissions/#server-to-server-app-secret-endpoints).

---

## 3. App-Specific Password Verification (Headless Protocol Apps)

Headless protocol apps such as **WebDAV** (`gateway.public_paths: ["/**"]`) accept HTTP Basic Auth (`username` + `fc_app_*`) from desktop clients and exchange them for a scoped `AppAccessToken` via `POST /api/auth/app-passwords/verify`:

```json
// POST /api/auth/app-passwords/verify
// Headers: X-FynnCloud-App-ID, X-FynnCloud-App-Secret (or in body)
{
  "username": "alice",
  "password": "fc_app_...",
  "app_id": "webdav",
  "app_secret": "<FYNNCLOUD_APP_SECRET>"
}
```

Response (`200 OK`):

```json
{
  "token": "<AppAccessToken JWT>",
  "expiresIn": 3600,
  "user": { "id": "...", "username": "alice" }
}
```

:::note[Field casing difference]
`POST /api/auth/app-passwords/verify` expects **`app_secret`** (snake_case) in the request body and returns **`expiresIn`** (camelCase), whereas `POST /api/apps/:appId/token` returns **`expires_in`** (snake_case).
:::

---

## 4. Native Companion Apps (OAuth 2.0 + PKCE)

Native iOS, macOS, Android, or desktop companion apps (such as **FynnCloud Talk for Apple**) authenticate through FynnCloud's built-in OAuth 2.0 Authorization Code + PKCE (`S256`) flow:

1. Declare allowed callback URIs under `oauth.redirect_uris` in `manifest.json` (e.g. `["fynncloud-talk://auth"]`).
2. Identify your native client as **`client_id=app:<appId>`** or **`client_id=app:<appId>:<variant>`** (for example `app:talk:ios`, `app:talk:desktop`).
3. Direct the user's system browser (`ASWebAuthenticationSession` / Custom Tabs) to `/auth/authorize` with `response_type=code`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, and `state`.
4. The user signs in (local, Passkey, TOTP, OIDC, or LDAP) and approves the app consent screen.
5. Exchange the authorization code at `POST /api/auth/oauth/token` for:
   - A short-lived scoped **`AppAccessToken`** (`grantID` bound)
   - A **30-day rotating `AppRefreshToken`** (with a **30-second reuse grace window** so flaky mobile networks do not falsely revoke a session when retrying a timed-out refresh)
6. Call `POST /api/auth/logout` with the grant-bound `AppAccessToken` on sign-out to immediately revoke the grant (writing a 60s `grant:revoked:{grantID}` tombstone in Redis and terminating active SSE streams).

---

## 5. Verifying Gateway HMAC-SHA256 Identity Signatures

On every authenticated request forwarded through `/api/apps/:appId/proxy/**`, FynnCloud Core injects trusted identity headers **and signs them** with your `FYNNCLOUD_APP_SECRET`:

| Header | Description |
| :--- | :--- |
| `X-FynnCloud-User-ID` | Authenticated FynnCloud user UUID (empty on anonymous `public_paths` / static shell requests) |
| `X-FynnCloud-Caller-App` | Caller's `appId` when invoked through the cross-app proxy (empty on direct user requests) |
| `X-FynnCloud-Gateway-Timestamp` | Unix timestamp (seconds) when the gateway signed the request |
| `X-FynnCloud-Gateway-Signature` | `sha256=<lowercase hex>` HMAC-SHA256 over the 5-line canonical payload |

### Canonical Signature Payload

```text
<timestamp>\n<METHOD>\n/<subpath>\n<userID>\n<callerAppID>
```

- `<METHOD>` is uppercase (e.g. `GET`, `POST`).
- `/<subpath>` is the normalized path forwarded to your app starting with `/` (without query string).
- `<userID>` and `<callerAppID>` are empty strings `""` if absent.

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

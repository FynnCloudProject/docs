---
title: Webhooks & Host Realtime (SSE)
description: Discover host capabilities, receive HMAC-SHA256 signed system webhooks, and fan out live app events through FynnCloud's host-multiplexed SSE stream (/api/events).
---

FynnCloud lets your app backend react to Core user, group, and file changes via signed webhooks, and fan out live updates over the host's single per-tab SSE connection — without every app opening its own WebSocket per browser tab.

All backend endpoints below authenticate with **`X-FynnCloud-App-ID`** + **`X-FynnCloud-App-Secret`** against **`FYNNCLOUD_API_URL`** and are **exempt from per-IP `.api` rate limiting**.

## Capability Discovery (`GET /api/apps/capabilities`)

Before calling host features, query `GET /api/apps/capabilities` (no extra scope required):

```json
{
  "notifications": true,
  "badges": true,
  "presence": true,
  "events": true,
  "realtime": true,
  "push": true,
  "accessScopes": true,
  "attachments": true
}
```

---

## 1. Signed Webhooks (`webhooks`)

Declare webhook subscriptions in `manifest.json`:

```json
{
  "permissions": ["users:events", "files:all:read"],
  "webhooks": {
    "endpoint": "/api/events/webhook",
    "events": [
      "user.created",
      "user.updated",
      "user.deleted",
      "group.member_added",
      "group.member_removed",
      "file.created"
    ]
  }
}
```

- `endpoint` defaults to `"/api/events/webhook"`.
- Delivery retries up to **3 attempts** (`2s`, `4s` backoff) until your server responds with HTTP `2xx` (10s timeout, redirects disallowed).

### Envelope Format

Every webhook `POST` sends the same outer JSON envelope:

```json
{
  "event": "file.created",
  "timestamp": "2026-12-08T14:00:00Z",
  "data": { ... }
}
```

### Supported Events & Exact `data` Schemas

Subscribing in `webhooks.events` is not sufficient on its own for broadcast system events — your app must also declare the required permission in `permissions`. In addition, Core automatically delivers **targeted app-owned events** (`notification.action`, `access_scope.grant_revoked`) directly to the owning app's webhook endpoint (`webhooks.endpoint`, defaulting to `/api/events/webhook`) without requiring you to list them in `webhooks.events`:

| Event | Required Scope | `data` Payload Fields |
| :--- | :--- | :--- |
| `file.created`, `file.updated`, `file.restored` | `files:all:read` | `{ fileID, name, size, contentType, parentID, userID }` |
| `file.deleted` | `files:all:read` | `{ fileID, userID, permanent }` (`false` = moved to trash, `true` = permanent delete) |
| `file.shared`, `file.unshared` | `files:all:read` | `{ fileID, shareType, userID }` (`shareType`: `"link"` \| `"internal"`) |
| `file.favorited`, `file.unfavorited` | `files:all:read` | `{ fileID, isFavorite, userID }` |
| `user.created`, `user.updated`, `user.deleted` | `users:events` | `{ userID, username, email?, displayName?, locale?, avatarUpdatedAt?, hasAvatar? }` |
| `group.member_added`, `group.member_removed` | `users:events` | `{ groupID, groupName, userID, username?, displayName?, locale?, avatarUpdatedAt?, groupDeleted? }` *(when a group is deleted, `group.member_removed` is dispatched with `groupDeleted: true`)* |
| `notification.action` | `notifications:send` *(targeted automatically; no subscription needed)* | `{ userID, notificationId, key, actionId }` — delivered only to the app that raised the notification |
| `access_scope.grant_revoked` | `files:grants` *(targeted automatically; no subscription needed)* | `{ fileID, grantID, scopeKey, userID }` — delivered only to the owning app when a file owner/manager revokes an `app_scope` grant from Drive, permanently deletes the file, or scheduled trash cleanup purges it |

### Verifying Webhook Signatures

Every webhook includes:
- `X-FynnCloud-Event: <event>`
- `X-FynnCloud-App-ID: <appId>`
- `X-FynnCloud-Signature: sha256=<hex>` computed as `HMAC-SHA256(FYNNCLOUD_APP_SECRET, rawRequestBody)`

Always verify the signature against the **raw request bytes** using constant-time comparison before parsing or processing:

```ts
import crypto from 'node:crypto';

export function verifyWebhookSignature(rawBody: Buffer, sigHeader: string | undefined, appSecret: string): boolean {
  if (!sigHeader || !appSecret) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(sigHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

---

## 2. Host-Multiplexed Real-Time Events (`realtime:push`)

Instead of opening a dedicated WebSocket or SSE connection per app per tab, apps with `realtime:push` publish events to `POST ${FYNNCLOUD_API_URL}/api/apps/realtime/publish`. FynnCloud fans them out over Redis Pub/Sub to each recipient's single `GET /api/events` SSE stream, and the host web shell forwards only your app's events into your iframe via [`fynncloud.onRealtime()`](/developer/apps/app-bridge/).

### Publishing Events (`POST /api/apps/realtime/publish`)

```json
{
  "events": [
    {
      "userIds": ["<uuid1>", "<uuid2>"],
      "event": "message.created",
      "data": { "roomId": "r1", "messageId": "m99" }
    }
  ]
}
```

- **Response (`200 OK`):** `{ "accepted": 1, "recipients": 2 }`.
- **Enforced limits:**
  - Request body cap: **4 MB**
  - Max events per request: **100**
  - Max recipients per event: **5,000**
  - Max encoded `{ appId, event, data }` payload per event: **256 KB** (send a small resync hint for large updates)
  - Event name regex: `[A-Za-z0-9_.:-]` (1–64 chars)

### Host SSE Stream Details (`GET /api/events`)

Both the web shell and standalone OAuth native apps (with `realtime:push`, `user:read`, or `notifications:send`) can subscribe directly to `GET /api/events` (`text/event-stream`):

- Emits initial `ready` (`{ serverTime, streamId }`), replays active persistent `notification.upsert` and `badge` snapshots, then streams live `app.realtime`, `notification.upsert`, `notification.dismiss`, `badge`, and `presence.updated` events.
- Sends `: ping` keepalive comments every **25 seconds** (also re-checking grant/app-password revocation and touching user presence).
- Maximum stream lifetime: **10 minutes** (bounded by token expiration); clients reconnect and trigger `onRealtimeReady()` to resynchronize any missed state.
- When authenticated with an `AppAccessToken`, `AppNotificationsController.shouldDeliver` strictly isolates the stream to envelopes belonging to `appToken.appID` (plus `presence.updated` if `user:read` is granted).

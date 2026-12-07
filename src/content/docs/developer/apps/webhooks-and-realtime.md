---
title: Webhooks & Host Realtime (SSE)
description: Discover host capabilities, receive HMAC-signed system webhooks, and fan out live app events through FynnCloud's host-multiplexed SSE stream (/api/events).
---

FynnCloud lets your app backend react to Core user/group/file changes via signed webhooks and fan out live updates over the host's single per-tab SSE connection — without every app opening its own WebSocket per browser tab.

All backend endpoints below authenticate with **`X-FynnCloud-App-ID`** + **`X-FynnCloud-App-Secret`** against `FYNNCLOUD_INTERNAL_API_URL` and are **exempt from per-IP `.api` rate limiting**.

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

## 1. Signed Webhooks (`events`)

Declare event subscriptions in `manifest.json`:

```json
{
  "permissions": ["users:events", "files:all:read"],
  "events": {
    "endpoint": "/webhooks/fynncloud",
    "subscriptions": ["user.created", "user.updated", "user.deleted", "group.members.changed", "file.uploaded"]
  }
}
```

### Supported Events & Payload Schemas

| Event | Required Scope | Payload Fields (`data`) |
| :--- | :--- | :--- |
| `user.created`, `user.updated` | `users:events` | `{ id, username, displayName, avatarUpdatedAt, hasAvatar }` |
| `user.deleted` | `users:events` | `{ id, username }` |
| `group.members.changed` | `users:events` | `{ groupId, groupDeleted, memberIds }` *(Note: `group.updated` / `group.deleted` are not dispatched separately — deletions arrive with `groupDeleted: true`)* |
| `file.uploaded`, `file.updated`, `file.deleted`, `file.moved` | `files:all:read` | File metadata envelope (`fileId`, `ownerId`, `name`, `parentId`, …) |
| `notification.action` | `notifications:send` *(targeted to owning app)* | `{ userID, notificationId, key, actionId }` — fired automatically when a user clicks an action button on a host notification |

### Verifying Webhook Signatures

Every webhook `POST` includes `X-FynnCloud-Signature: sha256=<hex>` computed as `HMAC-SHA256(FYNNCLOUD_APP_SECRET, rawBody)`. Always verify using constant-time comparison before processing.

---

## 2. Host-Multiplexed Real-Time Events (`realtime:push`)

Instead of opening a dedicated WebSocket or SSE connection per app per tab, apps with `realtime:push` publish events to `POST /api/apps/realtime/publish`. FynnCloud fans them out over Redis Pub/Sub to each recipient's single `GET /api/events` SSE stream, and the host web shell forwards only your app's events into your iframe via [`fynncloud.onRealtime()`](/developer/apps/app-bridge/).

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

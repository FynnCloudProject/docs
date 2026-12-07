---
title: Notifications, Badges & Presence
description: Send persistent host notifications with mobile HPKE push dispatch, manage App Switcher unread badges, and integrate with FynnCloud's 3-signal Presence Engine.
---

FynnCloud's notification and presence APIs let your app notify users, ring incoming calls, badge its App Switcher icon, and read or elevate live presence — even when your app has no open browser iframe (`"ui": { "background": false }`).

All backend endpoints below authenticate with **`X-FynnCloud-App-ID`** + **`X-FynnCloud-App-Secret`** against `FYNNCLOUD_INTERNAL_API_URL` and are **exempt from per-IP `.api` rate limiting**.

## 1. Persistent Notifications (`notifications:send`)

### Send or Update Notifications (`POST /api/apps/notifications`)

Notifications are idempotently keyed by `(appId, userId, key)`. Re-posting the same `key` updates the existing notification in place across all connected web tabs and automatically dispatches [Zero-Knowledge HPKE Push](/developer/apps/push/) alerts to registered mobile devices:

```json
{
  "userIds": ["<userUUID>"],
  "key": "call:room-42",
  "kind": "call",
  "title": "Incoming call from Alice",
  "body": "Design Sync",
  "route": "/rooms/room-42",
  "icon": "heroicons:phone-arrow-down-left",
  "avatarUserId": "<callerUUID>",
  "avatarText": "AL",
  "sound": "loop",
  "persistent": true,
  "desktop": true,
  "priority": "high",
  "ttlSeconds": 45,
  "metadata": { "callId": "c_91", "roomId": "room-42", "mode": "video" },
  "actions": [
    { "id": "accept", "label": "Answer", "icon": "heroicons:phone", "variant": "primary", "navigate": true, "route": "/rooms/room-42?join=1" },
    { "id": "decline", "label": "Decline", "icon": "heroicons:phone-x-mark", "variant": "danger", "navigate": false }
  ]
}
```

- **Response (`200 OK`):** `{ "delivered": 1, "ids": { "<userUUID>": "<notificationUUID>" } }`.
- **`expiresAt` / `ttlSeconds`:** Set either an explicit ISO-8601 `expiresAt` or `ttlSeconds` so stale calls and alerts auto-expire cleanly.
- **Action callbacks:** Clicking an action button delivers a targeted `notification.action` webhook to your app (see [Webhooks & Host Realtime](/developer/apps/webhooks-and-realtime/)).
- **Do Not Disturb suppression:** When a recipient's resolved presence is **`dnd`**, FynnCloud automatically overrides `effectiveSound` to `"none"` on both web SSE notifications and mobile HPKE push dispatches (preventing CallKit VoIP ringing while DND is active).

### Dismiss Notifications (`POST /api/apps/notifications/dismiss`)

```json
{
  "key": "call:room-42",
  "userIds": ["<userUUID>"]
}
```

Omit `userIds` to dismiss the key for all recipients. Returns `{ "dismissed": <count> }` and dispatches a silent `background` dismiss push to clear mobile lock screens.

---

## 2. Unread App Badges (`PUT /api/apps/badges`)

Requires **`notifications:send`**:

```json
{
  "badges": [
    { "userId": "<userUUID>", "badge": { "count": 3, "dot": "primary", "pulse": false, "tooltip": "3 unread messages" } },
    { "userId": "<otherUUID>", "badge": null }
  ]
}
```

Accepts up to **500** entries per call, returns `204 No Content`, and updates each user's App Switcher rail icon and `(N)` browser tab badge in real time.

---

## 3. The 3-Signal Presence Engine

FynnCloud computes every user's resolved presence by combining **three signals**:

1. **Live connectivity** (active `/api/events` SSE heartbeat in Redis)
2. **Manual user status** (`auto`, `online`, `busy`, `dnd`, `away`, `offline` + optional `statusMessage` up to 100 chars)
3. **App Activity Overlays** (highest precedence wins: **`in_call` > `presenting` > `in_meeting` > `focus`**)

### Reading Presence (`GET /api/apps/presence`)

Requires **`user:read`**. Optional query `?userIds=<uuid1>,<uuid2>` (up to 200 IDs):

```json
{
  "online": [{ "userId": "<uuid>", "lastSeenAt": "2026-12-02T14:00:00Z" }],
  "users": [
    {
      "userId": "<uuid>",
      "status": "busy",
      "presenceMode": "auto",
      "activity": "in_call",
      "activityAppId": "talk",
      "activityLabel": "In a call",
      "statusMessage": "Back at 15:00",
      "lastSeenAt": "2026-12-02T14:00:00Z"
    }
  ]
}
```

Users who manually set `presenceMode: "offline"` (Appear offline) are filtered out of `online`.

### Publishing Elevated App Activity (`PUT /api/apps/presence/activity`)

Requires **`presence:write`**. Lets an app temporarily elevate a user's activity headline without overwriting their manual presence setting:

```json
{
  "userId": "<userUUID>",
  "activity": "in_call",
  "label": "In a call",
  "ttlSeconds": 120
}
```

- `activity`: `"in_call"`, `"presenting"`, `"in_meeting"`, `"focus"`, or `null` to clear immediately.
- `ttlSeconds`: **`15`–`300` seconds** (stored in Redis `presence:activity:{userID_lower}` with up to 360s safety cap; refresh periodically while the call or session remains active).

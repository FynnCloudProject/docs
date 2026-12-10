---
title: Audio & Video Calls (LiveKit RTC)
description: Mint app-isolated LiveKit SFU room tokens, handle graceful P2P fallback, and moderate active rooms via FynnCloud's /api/rtc/* broker.
---

FynnCloud's **LiveKit RTC Broker** (`/api/rtc/*`) lets apps with audio/video calling mint participant tokens and moderate rooms without ever exposing LiveKit's master API secret or allowing cross-app room interference.

Apps declaring **`rtc:rooms`** call `/api/rtc/*` from their **backend** on `FYNNCLOUD_API_URL` using `X-FynnCloud-App-ID` + `X-FynnCloud-App-Secret`. Every room name is validated against `^[A-Za-z0-9._\-]{1,128}$` (disallowing `..`) and automatically isolated as **`app_<appId>_<room>`**.

:::tip[Web browser media capture]
Sandboxed opaque-origin web iframes cannot invoke `getUserMedia()` directly in Safari/Firefox. Declare **`media:capture`** alongside `rtc:rooms` to stream hardware mic/camera/screen tracks through the host WebRTC relay — see [Frontend App Bridge SDK](/developer/apps/app-bridge/#host-media-capture-relay-mediacapture).
:::

## 1. Check LiveKit Availability (`GET /api/rtc/status`)

```json
// Configured:
{ "enabled": true, "url": "wss://cloud.example.com/livekit" }

// Unconfigured (fall back to P2P WebRTC):
{ "enabled": false, "url": null }
```

---

## 2. Mint a Participant Token (`POST /api/rtc/token`)

Request:

```json
{
  "room": "room-42",
  "identity": "<userUUID>",
  "name": "Alice",
  "metadata": "{\"avatar\":\"...\"}",
  "canPublish": true,
  "canSubscribe": true,
  "canPublishData": true,
  "ttlSeconds": 3600
}
```

- `identity`: 1–128 chars.
- `ttlSeconds`: clamped to **`60`–`86400`** seconds (default `3600`).
- `canPublish` / `canSubscribe` / `canPublishData`: default `true`.

Response (`200 OK`):

```json
{
  "enabled": true,
  "url": "wss://cloud.example.com/livekit",
  "room": "app_talk_room-42",
  "token": "<HS256 LiveKit JWT>",
  "expiresIn": 3600
}
```

If LiveKit is not configured on the instance, `POST /api/rtc/token` still returns `200 OK` with `{ "enabled": false, "url": null, "room": null, "token": null, "expiresIn": null }` so your app can seamlessly fall back to P2P WebRTC.

---

## 3. Room Moderation (Twirp Proxy)

- **Mute/unmute a participant's audio tracks:**
  ```http
  POST /api/rtc/rooms/:room/mute
  Content-Type: application/json

  { "identity": "<userUUID>", "muted": true }
  ```
  Returns `204 No Content`. Internally calls LiveKit `GetParticipant` and `MutePublishedTrack` for every published `AUDIO` track.
- **Kick / remove a participant:**
  ```http
  DELETE /api/rtc/rooms/:room/participants/:identity
  ```
  Returns `204 No Content` (treats LiveKit `404 not_found` as idempotent success).

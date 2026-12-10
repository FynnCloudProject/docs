---
title: Permissions & API Allowlist
description: Canonical reference for all 15 FynnCloud capability scopes, AppAuthorizationPolicy REST allowlist, server-to-server App-Secret scopes, and the 409 upgrade consent gate.
---

FynnCloud enforces **least-privilege, default-deny authorization** for every third-party app. An app declares the scopes it needs under `permissions` in `manifest.json`, and Core enforces them on both user-delegated `AppAccessToken` requests (`AppAuthorizationPolicy`) and server-to-server `App-Secret` calls (`AppSecretAuth`).

## All 15 Valid Capability Scopes

Only these exact **15** strings are valid in `app-manifest-v1.json` and `AppScope.swift` — unknown strings are rejected at install time with `422 Unprocessable Entity`:

### File & Storage Scopes

| Scope | Capability Granted |
| :--- | :--- |
| `files:all:read` | Read any file/folder in the user's Drive, call drive-wide endpoints (`/all`, `/search`, `/recent`, `/favorites`, `/shared`, `/trash`, `/resolve`), and receive `file.*` webhooks |
| `files:all:write` | Upload, modify, rename, copy, move, or delete any file/folder in the user's Drive |
| `files:selected:read` | Read only files/folders explicitly passed via a file action, `pickFiles()`, or `new_file` hook (`fileIDs`) |
| `files:selected:write` | Write/create only inside explicitly selected writable files or the user-chosen `destination: "folder"` |
| `files:attachments` | Upload, read, and delete hidden app-managed attachments (`attachment: true` on `/api/files/multipart/initiate`, `DELETE /api/files/attachments/:id`, and backend `DELETE /api/apps/attachments/:id`) without write/delete access to the user's Drive |
| `files:grants` | Manage app-owned `AccessScope`s (`/api/apps/access-scopes`) via App-Secret and attach context-only `app_scope` grants (`/api/files/:id/access/grants`) on behalf of the acting user, strictly attenuated to the app's own file capabilities (see [File Access, Grants & Attachments](/developer/files/access-and-grants/)) |
| `storage:app` | Store, retrieve, list, and delete app-owned non-user binary objects in Core storage (`GET/PUT/DELETE /api/apps/storage/**`, `GET /api/apps/storage`) with per-app quotas and optional `?process=avatar` image normalization (see [App-Owned Object Storage](/developer/apps/runtime-and-security/#app-owned-object-storage-storageapp)) |

### User, Directory & Events

| Scope | Capability Granted |
| :--- | :--- |
| `user:read` | Read `/api/user/me`, `/api/user/quotas`, `/api/user/:id/avatar`, `/api/directory/recipients`, `/api/directory/groups`, `/api/directory/users/:id/avatar`, `/api/presence`, and receive `presence.updated` on `/api/events` |
| `groups:read` | Server-to-server (`X-FynnCloud-App-Secret`) resolution of group memberships (`/api/directory/groups/:groupID/members`) |
| `users:events` | Subscribe to `user.*` and `group.*` webhooks |
| `presence:write` | Update signed-in user's Core presence (`PUT /api/user/status`) and publish elevated app activity headlines (`PUT /api/apps/presence/activity`) |

### Notifications, Realtime, Calling & Media

| Scope | Capability Granted |
| :--- | :--- |
| `notifications:send` | Send/dismiss persistent host notifications (`POST /api/apps/notifications`), set App Switcher badges (`PUT /api/apps/badges`), and register mobile push devices (`/api/push/devices`) |
| `realtime:push` | Fan out live events to the app's browser frames over the host SSE stream (`POST /api/apps/realtime/publish`) |
| `rtc:rooms` | Mint namespaced LiveKit SFU room tokens & moderate rooms (`/api/rtc/*`). Combined with `notifications:send`, also unlocks iOS **PushKit VoIP** (`apns-voip`). |
| `media:capture` | Request microphone, camera, or screen capture through the host WebRTC media relay |

:::note[No separate `push:voip` scope or manifest flag]
iOS PushKit VoIP registration (`apns-voip`) is authorized automatically when an app declares both **`notifications:send`** and **`rtc:rooms`** in `permissions`.
:::

---

## `AppAccessToken` REST API Allowlist (`AppAuthorizationPolicy`)

`AppAuthorizationPolicy` uses **default-deny whole-segment matching**. An `AppAccessToken` JWT (issued to an app iframe, background file action, app-password session, or native OAuth client) may **only** call the routes below — every other route (admin, settings, user security, public link management, core document editor) returns **`403 Forbidden`**:

| Endpoint | HTTP Methods | Required Scope(s) | Additional Constraints |
| :--- | :--- | :--- | :--- |
| `/api/files/:id`, `/api/files/:id/download`, `/api/files/:id/thumbnail` | `GET`, `HEAD` | `files:all:read`, `files:selected:read`, `files:attachments`, **or** `files:grants` | Object-level confinement via `FileAccessService`: `files:selected:read` → `fileIDs`; `files:attachments` → own hidden attachments; `files:grants` → files granted to own `AccessScope`s |
| `/api/files/:id/versions` | `GET`, `HEAD` | `files:all:read` **or** `files:selected:read` | `files:selected:read` is strictly confined to `fileIDs` |
| `/api/files/all`, `/search`, `/recent`, `/favorites`, `/shared`, `/shared-with-others`, `/trash`, `/resolve` | `GET`, `HEAD` | **`files:all:read`** *(required)* | Drive-wide routes reject `files:selected:read`-only tokens |
| `/api/files/:id/activity` | `GET`, `HEAD` | (`files:all:read` or `files:selected:read`) **AND** `user:read` | Requires both file read and `user:read` |
| `/api/files/multipart/initiate` | `POST` | `files:all:write`, `files:selected:write`, **or** `files:attachments` | With `files:attachments` only, requires `"attachment": true` and no `parentID` |
| `/api/files/attachments/:id` | `DELETE` | **`files:attachments`** | Permanently deletes a hidden attachment uploaded by the acting user for this app (disallowed for share-link tokens) |
| `/api/files/:id/access`, `/api/files/:id/access/grants`, `/api/files/:id/access/grants/:grantID` | `GET`, `POST`, `PATCH`, `DELETE` | **`files:grants`** *(+ matching file capability)* | Strictly own `app_scope` grants (`viewer`/`editor`, `visibility: "context"`, zero emails; never `user`/`group`, `manager`, or share-link tokens). See [Capability Attenuation](/developer/files/access-and-grants/#capability-attenuation-no-privilege-escalation) |
| `/api/files/**` (create, rename, copy, move, trash, versions) | `POST`, `PUT`, `PATCH`, `DELETE` | `files:all:write` **or** `files:selected:write` | **Always forbidden:** `/api/files/:id/access/links`, `/api/files/:id/editor` (`403`) |
| `/api/activities` | `GET`, `HEAD` | **`files:all:read` AND `user:read`** | Disallowed for anonymous share-link tokens |
| `/api/user/me`, `/api/user/quotas`, `/api/user/:userID/avatar` | `GET`, `HEAD` | `user:read` | Disallowed for anonymous share-link tokens |
| `/api/user/status` | `PUT` | `presence:write` | Updates signed-in user's Core presence mode & status message |
| `/api/directory/recipients`, `/api/directory/groups`, `/api/directory/users/:userID/avatar` | `GET`, `HEAD` | `user:read` | Group member lists (`/groups/:id/members`) are **not** accessible to `AppAccessToken` — use App-Secret with `groups:read` |
| `/api/presence` | `GET`, `HEAD` | `user:read` | Live presence resolution (`?userIds=...`, max 200) |
| `/api/events` | `GET` | `realtime:push`, `user:read`, **or** `notifications:send` | SSE stream filtered to `appToken.appID` (plus `presence.updated` with `user:read`) |
| `/api/push/devices`, `/api/push/devices/:id`, `/api/push/devices/installation/:id` | `PUT`, `GET`, `DELETE` | `notifications:send` | `apns-voip` additionally requires `rtc:rooms` |
| `/api/apps/integrations` | `GET`, `HEAD` | *(any non-share app token)* | Discovers status of target apps declared in `integrations` |
| `/api/apps/:selfAppId/proxy/**` | All proxy methods | *(any token for that app)* | Always allowed (including share-scoped tokens) |
| `/api/apps/:targetAppId/proxy/**` | All proxy methods | `integrations` declaration | Only for non-share tokens whose `allowedTargetApps` includes `targetAppId` |
| `/api/auth/logout` | `POST` | Grant-bound OAuth app token (`grantID != nil`) | Revokes the app's own OAuth grant |

---

## Server-to-Server App-Secret Endpoints

Backend calls authenticated with `X-FynnCloud-App-ID` + `X-FynnCloud-App-Secret` on `FYNNCLOUD_API_URL` are verified by `AppSecretAuth` (and exempt from per-IP `.api` rate limiting on `/api/apps/*`):

| Backend Endpoint | Required Manifest Permission | Guide |
| :--- | :--- | :--- |
| `GET /api/apps/capabilities` | *(none)* | [Webhooks & Realtime](/developer/apps/webhooks-and-realtime/) |
| `GET /api/apps/access-scopes`, `GET /api/apps/access-scopes/grants`, `PUT /api/apps/access-scopes/:scopeKey`, `DELETE /api/apps/access-scopes/:scopeKey` | `files:grants` | [File Access, Grants & Attachments](/developer/files/access-and-grants/) |
| `DELETE /api/apps/attachments/:fileID` | `files:attachments` | [File Access, Grants & Attachments](/developer/files/access-and-grants/) |
| `GET /api/apps/storage`, `PUT /api/apps/storage/**`, `GET /api/apps/storage/**`, `DELETE /api/apps/storage/**` | `storage:app` | [Runtime, Storage & Cross-App Proxy](/developer/apps/runtime-and-security/#app-owned-object-storage-storageapp) |
| `POST /api/apps/notifications`, `/notifications/dismiss`, `PUT /api/apps/badges` | `notifications:send` | [Notifications, Badges & Presence](/developer/apps/notifications-and-presence/) |
| `GET /api/apps/presence` | `user:read` | [Notifications, Badges & Presence](/developer/apps/notifications-and-presence/) |
| `PUT /api/apps/presence/activity` | `presence:write` | [Notifications, Badges & Presence](/developer/apps/notifications-and-presence/) |
| `POST /api/apps/realtime/publish` | `realtime:push` | [Webhooks & Realtime](/developer/apps/webhooks-and-realtime/) |
| `GET /api/directory/recipients`, `GET /api/directory/groups`, `GET /api/directory/users/:userID/avatar` | `user:read` *(or `groups:read` for `/groups`)* | [Backend REST API](/developer/backend/rest-api/) |
| `GET /api/directory/groups/:groupID/members` | `groups:read` | [Backend REST API](/developer/backend/rest-api/) |
| `GET /api/rtc/status`, `POST /api/rtc/token`, `POST /api/rtc/rooms/:room/mute`, `DELETE /api/rtc/rooms/:room/participants/:identity` | `rtc:rooms` | [Audio & Video Calls (LiveKit RTC)](/developer/apps/livekit-rtc/) |
| `/api/apps/:targetId/proxy/**` *(with `X-FynnCloud-User-ID`)* | `integrations` entry for `targetId` | [Runtime, Storage & Cross-App Proxy](/developer/apps/runtime-and-security/) |

---

## Permission & Integration Upgrade Gate (`409 Conflict`)

When an administrator upgrades an installed app via `POST /api/admin/apps/install`, FynnCloud compares the new `manifest.json` against the currently approved manifest:

- If the update **adds any new entry to `permissions`** OR **adds a target app, changes its version range, or escalates `access` from `"read"` to `"write"` in `integrations`**, the backend returns **`409 Conflict`** detailing the newly requested capabilities.
- The Admin UI presents a confirmation prompt and re-submits with `approve_permission_changes: true` only after explicit admin consent.

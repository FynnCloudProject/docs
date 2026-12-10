---
title: File Access, Grants & Attachments
description: Unified file authorization model (FileAccessService, file_grants, visibility), app-managed AccessScopes, capability attenuation, hidden app attachments, and background file actions.
---

All file authorization in FynnCloud flows through a single source of truth — `FileAccessService` — backed by unified principal grants (`file_grants`), anonymous public links (`share_links`), and app-managed audiences (`access_scopes`).

## 1. Roles, Inheritance & Precedence

| Role | Read / Preview / Download | Edit / Upload / Rename / Delete | Manage Grants & Public Links (`.share`) |
| :--- | :---: | :---: | :---: |
| **`viewer`** | Yes | No | No |
| **`editor`** | Yes | Yes | No |
| **`manager`** | Yes | Yes | Yes |
| **Owner** | Yes | Yes | Yes *(+ Trash/restore on own files)* |

- **Folder inheritance:** Grants on any folder cascade to all non-trashed descendants (`[fileID] + item.ancestorIDs`).
- **Highest role wins:** When a caller matches multiple grants (for example `viewer` via a group and `editor` via a direct share or `AccessScope`), Core grants the highest matching role.
- **No existence leaks:** Non-owners with zero matching grants (or requesting a trashed item) receive **`404 Not Found`**; callers with a matching grant that lacks the required permission (e.g. `viewer` trying to write) receive **`403 Forbidden`**.

---

## 2. Unified `file_grants` & Visibility

Every authenticated file share is stored in `file_grants` with one of three principal types and a `visibility` flag:

| `granteeType` | Target | Default `visibility` | Emails |
| :--- | :--- | :--- | :--- |
| `"user"` | Direct user UUID (`granteeUserID`) | `"drive"` | Opt-in (`notify: false` default) |
| `"group"` | FynnCloud group ID (`granteeGroupID`, including `all_users`, evaluated live) | `"drive"` | Opt-in (`notify: false` default) |
| `"app_scope"` | App-managed `AccessScope` (`scopeKey` or `granteeScopeID`) | `"context"` | **Never sent** |

### `drive` vs `context` Visibility

- **`visibility: "drive"`:** Explicit Drive share. Appears in **Shared with me** (`/api/files/shared`), **Shared with others** (`/api/files/shared-with-others`), Drive search (`/api/files/search`), and desktop/iOS `SyncLog`.
- **`visibility: "context"`:** Implicit/in-app grant (such as a Drive file posted in a Talk room). Grants direct access (preview, download, thumbnail, document editor) without cluttering **Shared with me**, Drive search, or desktop sync, while still appearing as a single revocable row (e.g. `Talk · #engineering`) in the file's **Share** dialog (`GET /api/files/:id/access`).

### Unified File Access Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/files/:id/access` | Owner / Manager / App (`files:grants`) | Returns `{ grants: [FileGrantDTO], links: [ShareLinkDTO] }` (app tokens receive only their own `app_scope` grants and `links: []`) |
| `POST` | `/api/files/:id/access/grants` | Owner / Manager / App (`files:grants`) | Create or upsert a `user`, `group`, or `app_scope` grant |
| `PATCH` | `/api/files/:id/access/grants/:grantID` | Owner / Manager / App (`files:grants`) | Update `role` on an existing grant (`manager` disallowed for `app_scope`) |
| `DELETE` | `/api/files/:id/access/grants/:grantID` | Owner / Manager / App (`files:grants`) | Revoke a grant (`204 No Content`) |
| `POST` / `DELETE` | `/api/files/:id/access/links`, `/access/links/:linkID` | Owner / Manager *(forbidden for apps)* | Create or revoke `view_only`, `file_drop`, or `collaborative` public links (rejected for hidden attachments) |

---

## 3. App-Managed Access Scopes (`files:grants`)

Collaborative apps such as **FynnCloud Talk** should never request `files:all:write` or spray per-user shares when a file is shared in a room or conversation. Instead, sync each container as an **`AccessScope`** using `X-FynnCloud-App-ID` + `X-FynnCloud-App-Secret`:

### Syncing Membership (`PUT /api/apps/access-scopes/:scopeKey`)

```json
{
  "name": "#engineering",
  "userIDs": ["<direct-member-uuid>"],
  "groupIDs": [7]
}
```

- Up to **10,000 members** per scope; `scopeKey` up to 128 chars (`[A-Za-z0-9._:-]`), `name` up to 120 chars.
- Core stores direct `userIDs` (`access_scope_users`) and linked `groupIDs` (`access_scope_groups`), evaluating group memberships (including `all_users`) dynamically at access-check time. When someone leaves the room or linked group, access to every file granted to that scope ends immediately.
- **Deleting a scope (`DELETE /api/apps/access-scopes/:scopeKey`):** Atomically removes the scope and cascade-revokes every `file_grants` row pointing to it (`204 No Content`).

### Handling Transient Failures, Revocations & Drift

Because an app mirrors container membership into Core and references granted files locally, app backends should pair synchronous `PUT`/`DELETE` calls with:

1. **Handling automatic `access_scope.grant_revoked` webhooks:** Whenever a file owner or manager revokes an `app_scope` grant from the Files Share dialog, permanently deletes the file, or scheduled trash cleanup purges it, Core automatically delivers a targeted **`access_scope.grant_revoked`** webhook (`{ fileID, grantID, scopeKey, userID }`) to your app's webhook endpoint — no `webhooks.events` subscription required (see [Webhooks & Host Realtime](/developer/apps/webhooks-and-realtime/)).
2. **An in-memory retry queue** (e.g. flushing failed `PUT`/`DELETE` room IDs every 15 seconds) so transient Core restarts heal automatically.
3. **Periodic full reconciliation** (e.g. on boot and every 10 minutes):
   - Upsert every active local container, call **`GET /api/apps/access-scopes`** (returns `[AccessScopeDTO]` owned by your app), and `DELETE` any orphaned remote scope whose container no longer exists locally.
   - Call **`GET /api/apps/access-scopes/grants`** (returns `[{ scopeKey, fileID, role }]` for every active `app_scope` grant targeting your scopes) to reconcile any revocation webhooks missed while your container was down.

### Attaching a Grant to a File (`POST /api/files/:fileID/access/grants`)

Called with the **acting user's** `Authorization: Bearer <AppAccessToken>` (never App-Secret alone):

```json
{
  "granteeType": "app_scope",
  "scopeKey": "room:<room-uuid>",
  "role": "viewer",
  "visibility": "context",
  "notify": false
}
```

### Capability Attenuation (No Privilege Escalation)

Core strictly enforces that an app **can never grant stronger access on a file than the capability it holds on that file** (in addition to `files:grants` and the acting user holding `.share` on Drive files or ownership on attachments):

| Target File | Operation / Role | Required App Capability (in addition to `files:grants`) |
| :--- | :--- | :--- |
| **Drive file** (`app_id == nil`) | Grant `viewer` (`POST`) | `files:all:read`, **or** `files:selected:read` with `fileID`/ancestor in `allowedFileIds` |
| **Drive file** (`app_id == nil`) | Grant or upgrade to `editor` (`POST` / `PATCH`) | Read capability **AND** write capability (`files:all:write`, **or** `files:selected:write` with `fileID`/ancestor in `allowedFileIds` and `destination == nil`) |
| **Drive file** (`app_id == nil`) | List, revoke, or downgrade (`GET`, `DELETE`, `editor → viewer`) | Read capability on the file **OR** an existing grant owned by this app |
| **Own hidden attachment** (`app_id == appId`) | Grant `viewer` or `editor` | `files:attachments` |
| **Another app's hidden attachment** | Any | **Always `403 Forbidden`** |

For example, **Talk** declares `files:all:read`, `files:selected:write`, `files:attachments`, and `files:grants` (never `files:all:write`). That lets Talk grant `viewer` on any Drive file, grant `editor` only on Drive files the user explicitly selected via **Share in Talk** or `pickFiles()`, and freely upload/grant its own chat attachments.

---

## 4. Hidden App Attachments (`files:attachments`)

Files uploaded directly inside an app (like chat images, voice notes, or PDFs dropped into Talk) should be stored as **hidden app attachments** rather than polluting the user's Drive folders:

1. Call [`POST /api/files/multipart/initiate`](/developer/backend/multipart-uploads/) with the acting user's `AppAccessToken` (`files:attachments`), passing `"attachment": true` and **omitting `parentID`**.
2. Core sets `file_metadata.app_id = appToken.appID`. Hidden attachments:
   - Count toward the uploader's storage quota and support thumbnails, `Range` streaming, and previews.
   - Are **excluded** from Drive listings (`/all`, `/recent`, `/favorites`, `/shared`, `/trash`), Drive search, desktop/iOS `SyncLog`, and public share links.
   - Can be promoted into a user's Drive at any time via `POST /api/files/copy` (**Save to Drive**), which clears `app_id` on the copy.
3. Grant the uploaded attachment to your conversation's `AccessScope` via `POST /api/files/:fileID/access/grants`.
4. **Cleanup:** Delete unreferenced attachments via `DELETE /api/files/attachments/:fileID` (acting user's `AppAccessToken`) or `DELETE /api/apps/attachments/:fileID` (App-Secret — rejects regular Drive files with `403`). Any abandoned attachment that was never granted to a scope is reaped automatically after **24 hours** by the hourly `UploadCleanupJob`.

---

## 5. Background File Actions (`mode: "background"`)

When a user triggers a `hooks.file_actions` entry with `"mode": "background"` (for example Zipper's **Compress to ZIP**), FynnCloud Server **does not open an iframe**. Instead, it mints a file/folder-confined `AppAccessToken` (`files:selected:read` + `files:selected:write` scoped to `destination`) and sends an HTTP `POST` directly to your app's `target` route:

```json
{
  "token": "<confined AppAccessToken JWT>",
  "parentID": "<destination folder UUID when destination:'folder', or current folder UUID>",
  "actionId": "compress-zip",
  "files": [
    { "id": "<fileUUID>", "name": "report.pdf", "isDirectory": false }
  ]
}
```

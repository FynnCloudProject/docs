---
title: Frontend App Bridge SDK
description: Complete reference for @fynncloud/app-bridge — fynncloud.fetch(), BridgeContext, host events, native modals/pickers, per-browser storage, and the media:capture relay.
---

**`@fynncloud/app-bridge`** is the browser SDK for apps with a web UI (`ui` declared in `manifest.json`). Every UI app renders inside a full-canvas sandboxed opaque-origin `<iframe>` beside FynnCloud's left `AppRail`, and uses `@fynncloud/app-bridge` to talk to the host shell over `window.postMessage`.

## Installation & Bootstrap

```bash
npm install @fynncloud/app-bridge
```

```ts
import fynncloud from '@fynncloud/app-bridge';

fynncloud.on('init', (ctx) => {
  console.log('App:', ctx.appId, 'Theme:', ctx.theme, 'User:', ctx.user);
});

// Signal readiness to the FynnCloud host (also reports subpath changes on popstate)
fynncloud.init();
```

`fynncloud.init()` automatically keeps `.dark` / `.light` classes on `document.documentElement` synchronized with the host theme, and ignores `postMessage` frames whose `event.source !== window.parent`.

---

## How `fynncloud.fetch()` Routes URLs

Because your iframe runs with an opaque (`null`) origin, `window.fetch` cannot send cookies and relative `/api/...` paths would hit the FynnCloud host root instead of your container. Always use `fynncloud.fetch()`:

| Call | Resolved URL | Auth |
| :--- | :--- | :--- |
| `fynncloud.fetch('/api/items')` | `/api/apps/<appId>/proxy/api/items` *(your backend)* | `Authorization: Bearer <token>` + auto-retry once on `401` |
| `fynncloud.fetch('/api/presence')` | `${context.apiBase}/api/presence` *(Core API)* | Same |
| ``fynncloud.fetch(`${fynncloud.context.apiBase}/api/files/all`)`` | `${context.apiBase}/api/files/all` *(Core API)* | Same |
| `fynncloud.fetchApp('calendar', '/api/events')` | `${context.apiBase}/api/apps/calendar/proxy/api/events` | Cross-app proxy (requires `integrations` entry) |

:::tip[User avatars inside opaque-origin iframes]
Because your iframe runs with `Origin: null`, cross-origin requests to Core endpoints that do not emit `Access-Control-Allow-Origin` for opaque origins (such as `/api/user/:id/avatar`) will fail CORS preflight. Proxy user avatars through your own app backend instead (your backend can fetch `GET /api/directory/users/:userID/avatar` with App-Secret + `user:read`, which also works for anonymous guest views).
:::

---

## `BridgeContext` & `BridgeUser` Reference

Accessible via `fynncloud.context` and emitted on the `'init'` event:

### `BridgeContext` Fields

| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `appId` | `string \| null` | `null` | Manifest ID of this app |
| `theme` | `'dark' \| 'light'` | `'dark'` | Active host color scheme |
| `primaryColor` | `string` | `'#6366f1'` | Instance branding primary color |
| `locale` | `string` | `'en'` | Active UI locale (`en`, `de`, `fr`, `it`) |
| `token` | `string \| null` | `null` | Current scoped `AppAccessToken` JWT (`null` in public mode) |
| `apiBase` | `string \| null \| undefined` | `undefined` | FynnCloud Core API origin |
| `hostOrigin` | `string \| undefined` | `undefined` | Top-level FynnCloud web origin (e.g. `https://cloud.example.com`) sent by the host shell — useful for building shareable `/p/<appId>/...` or `/apps/<appId>/...` URLs from an opaque-origin iframe |
| `version` | `string \| null \| undefined` | `undefined` | Running FynnCloud Server version |
| `subroute` | `string \| undefined` | `''` | Active subpath inside the app (synced with host URL) |
| `publicMode` | `boolean \| undefined` | `false` | `true` when loaded anonymously inside the host's [Public App Page](/developer/apps/runtime-and-security/#public-app-pages-pappidsubroute) (`/p/<appId>/<subroute>`) |
| `readOnly` | `boolean \| undefined` | `false` | `true` when opened on a read-only file/share |
| `realtimeStream` | `boolean \| undefined` | `true` | `false` when hidden/non-leader tab or over browser stream cap |
| `hostRealtime` | `boolean \| undefined` | `false` | `true` when the host forwards `POST /api/apps/realtime/publish` events via `onRealtime()` (so your app needs no SSE/WS of its own) |
| `hostHidden` | `boolean \| undefined` | `false` | Whether the host browser tab is currently hidden (`document.hidden`) |
| `user` | `BridgeUser \| null` | `null` | Signed-in user info (see below; `null` on anonymous share links) |
| `integrations` | `BridgeAppIntegration[] \| undefined` | `[]` | Resolved availability & compatibility status for every target app declared in `integrations` |
| `fileAction` | `Record<string, any> \| null` | `null` | Active file-hook or `new_file` payload |
| `fileId` / `fileName` | `string \| null` | `null` | Convenience file ID and filename for single-file hooks |

### `BridgeUser` (Exact Fields)

:::caution[No `email`, `name`, or `role` on `BridgeUser`]
`BridgeUser` intentionally omits email addresses and admin roles. Without the `user:read` permission, `context.user` contains **only `{ id }`**!
:::

```ts
export interface BridgeUser {
  id: string;
  username?: string;
  displayName?: string | null;
  avatarUpdatedAt?: string | null;
  status?: 'online' | 'busy' | 'dnd' | 'away' | 'offline';
  presenceMode?: 'auto' | 'online' | 'busy' | 'dnd' | 'away' | 'offline';
  statusMessage?: string | null;
  activity?: string | null;
  activityLabel?: string | null;
}
```

---

## Host Broadcast Events

Subscribe with `const unsub = fynncloud.on('<event>', handler)` (returns an unsubscribe function):

| Event Name | Payload Shape | When It Fires |
| :--- | :--- | :--- |
| `init` | `BridgeContext` | Initial handshake after `fynncloud.init()` |
| `tokenRefresh` | `string` (new JWT) | Host proactively refreshed the `AppAccessToken` |
| `tokenError` | `{ reason: string }` | Host failed to renew the session token |
| `fileAction` | `Record<string, any>` | User invoked a file hook or `new_file` action |
| `themeChange` | `{ theme: 'dark' \| 'light', primaryColor?: string }` | User toggled Light/Dark theme or branding color changed |
| `subrouteChange` | `{ subroute: string }` | Host navigated to a new subpath inside your app |
| `localeChange` | `{ locale: string }` | User switched workspace language |
| `sessionAction` | `{ actionId: string, ... }` | User clicked a button on the floating Active Session mini-bar |
| `notificationAction` | `{ id: string, actionId: string, route?: string }` | User clicked an action button on a host persistent notification |
| `presenceUpdated` | `BridgePresenceEntry` | A user's presence/activity changed (also updates `context.user` when matching current user) |
| `lifecycle` | `{ realtimeStream: boolean, hidden: boolean }` | Host tab visibility or realtime stream leadership changed |
| `realtime` | `{ event: string, data: any }` | Backend published an event via `POST /api/apps/realtime/publish` (typed wrapper: `onRealtime(cb)`) |
| `realtimeReady` | `{}` | Host SSE stream connected or reconnected — re-fetch missed state here (typed wrapper: `onRealtimeReady(cb)`) |

---

## SDK Methods Reference

Standard RPCs time out after **10 seconds**; interactive UI RPCs (`confirm`, `pickFiles`) time out after **10 minutes**.

### Lifecycle, Auth & Networking

| Method | Signature | Behavior |
| :--- | :--- | :--- |
| `init()` | `init(): this` | Reports current proxy subpath (`fynncloud:ready`) and starts receiving host events |
| `on()` | `on<T>(event, handler): UnsubscribeFn` | Subscribe to any host broadcast event |
| `onRealtime()` | `onRealtime<T>(handler: (event, data: T) => void): UnsubscribeFn` | Subscribe to backend events published via `POST /api/apps/realtime/publish` |
| `onRealtimeReady()` | `onRealtimeReady(handler: () => void): UnsubscribeFn` | Fires whenever the host SSE stream connects/reconnects (resync point) |
| `fetch()` | `fetch(input: string \| URL, init?: RequestInit): Promise<Response>` | Injects `Authorization: Bearer <token>`, **retries once on `401`** after refreshing the token (unless body is a `ReadableStream`), and resolves root-relative paths onto your app proxy (or `context.apiBase` for `/api/apps/*`, `/api/presence*`, `/api/user/status`) |
| `fetchApp()` | `fetchApp(targetAppId, path, init?): Promise<Response>` | Calls another app declared in `integrations` via `/api/apps/<targetAppId>/proxy/<path>` |
| `getIntegration()` | `getIntegration(targetAppId): BridgeAppIntegration \| null` | Synchronous lookup of a declared target app's `{ installed, runnable, compatible, available, access, version }` |
| `getToken()` | `getToken(forceRefresh = false): Promise<{ token: string \| null }>` | Fetch current or freshly minted `AppAccessToken` |
| `ping()` | `ping(): Promise<{ pong: boolean, timestamp: number, version?: string }>` | Healthcheck host bridge connectivity |

### Host UI, Navigation, Badges & Sessions

| Method | Signature | Behavior |
| :--- | :--- | :--- |
| `getTheme()` | `getTheme(): Promise<{ theme, primaryColor }>` | Query current theme and branding color |
| `getFileAction()` | `getFileAction(): Promise<any>` | Retrieve pending file-action payload |
| `navigate()` | `navigate(path, options?: boolean \| { external?, replaceState? })` | Update host URL subroute or navigate externally (supports boolean legacy 2nd arg for `external`) |
| `close()` | `close(): Promise<{ success: boolean }>` | Close an open modal file editor / overlay |
| `openFilePreview()` | `openFilePreview(fileId, fileName?, mimeType?)` | Launch FynnCloud's native Image / Video / PDF / Audio viewer overlay |
| `setBadge()` | `setBadge(badge: BridgeAppBadge \| null)` | Set unread `count`, colored `dot` (`emerald`/`amber`/`red`/`primary`), `pulse`, and `tooltip` on the App Switcher rail icon (`null` clears) |
| `setActiveSession()` | `setActiveSession(session: BridgeActiveSession \| null)` | Render the floating bottom-center **Active Session mini-bar** (`title`, `subtitle`, `status: 'live'\|'playing'\|'recording'\|'active'`, `startedAt` live timer, `returnPath`, `keepAlive` [default `true` keeps iframe mounted while user browses Files!], `actions[]` emitting `sessionAction`) |

### Modals, Pickers, Notifications & Presence

| Method | Signature | Behavior |
| :--- | :--- | :--- |
| `confirm()` | `confirm({ title, description?, confirmLabel?, cancelLabel?, variant?: 'primary'\|'danger' }): Promise<boolean>` | Show a native FynnCloud confirmation dialog (10-min timeout) |
| `pickFiles()` | `pickFiles({ multiple?, accept?, title? }): Promise<BridgePickedFile[] \| null>` | Open FynnCloud's native Drive file picker (`null` if cancelled); selected file IDs are authorized on the app token for `files:selected:read` |
| `showToast()` | `showToast(message, type = 'info', duration = 3000)` | Display an ephemeral toast banner (`info`, `success`, `warning`, `error`) |
| `notify()` | `notify(options: BridgeNotificationOptions)` | Display a rich or persistent top-right notification card (`id`, `title`, `body`, `avatarText`/`avatarUrl`, `route`, `actions[]`, `persistent`, `expiresAt`, `sound: 'none'\|'chime'\|'loop'`, `tag`, `desktop`) |
| `dismissNotification()` | `dismissNotification(id: string)` | Dismiss an active host notification by its app-scoped `id` |
| `getPresence()` | `getPresence(userIds?: string[]): Promise<{ users: BridgePresenceEntry[] }>` | Fetch live presence & activity (requires `user:read`) |
| `setStatus()` | `setStatus({ presenceMode?, statusMessage?, clearStatusMessage?, expiresInMinutes? }): Promise<BridgePresenceEntry>` | Update the signed-in user's Core presence mode or status note (requires `presence:write`) |

### Per-Browser Scoped Key-Value Storage (`fynncloud.storage`)

:::caution[Backed by host `localStorage`, NOT server-synced]
Because opaque-origin iframes cannot access `window.localStorage` directly, `fynncloud.storage` proxies key-value storage onto the **host browser's `localStorage`**, namespaced per app ID. Data is **local to that browser/device** — it is **not** stored in PostgreSQL or synced across devices. Use `runtime.database: true` for cross-device state.
:::

- `fynncloud.storage.get<T>(key)` / `.set(key, value)` / `.delete(key)`
- Limits enforced by the host: valid key regex, maximum **64 KB per value**, maximum **50 keys per app** (or **16 KB per value** / **30 keys** when running in anonymous `publicMode` under `/p/<appId>/<subroute>`).

---

## Public Mode (`/p/<appId>/<subroute>`)

When a UI app opts in with `"ui": { "public_pages": true }` and a visitor opens `/p/<appId>/<subroute>`, the FynnCloud host shell boots the iframe in **public mode**:

- `fynncloud:init` delivers `{ appId, apiBase, hostOrigin, theme, primaryColor, locale, publicMode: true, subroute }` with no `token` or `user` (and `publicSubroute=<subroute>` is also attached to the iframe URL query string).
- Live `themeChange` / `localeChange` broadcasts, `getTheme`, `fynncloud.storage` (isolated under `fynncloud_public_app:<appId>:`), and the `media:capture` WebRTC relay (when `media:capture` is declared in `permissions`) all remain available.
- `fynncloud.fetch('/api/public/...')` automatically skips user-token lookup and `401` token-refresh retries while still resolving paths onto `/api/apps/<appId>/proxy/...`, so you can pass your own guest headers (e.g. `X-App-Guest-Token`).
- Authenticated bridge RPCs (`getToken`, `pickFiles`, `setBadge`, `getPresence`, `setStatus`) are unavailable in public mode.

---

## Host Media Capture Relay (`media:capture`)

Because opaque-origin (`sandbox` without `allow-same-origin`) iframes cannot invoke `navigator.mediaDevices.getUserMedia()` or `getDisplayMedia()` reliably across browsers (Safari/Firefox reject opaque origins), FynnCloud provides a **host WebRTC loopback media relay** for apps declaring `media:capture`:

1. The app sends a `postMessage` handshake with a `MessageChannel` `directPort` using `fynncloud:media:*` messages (requesting `audio`, `video`, or `display` capture, device enumeration, or track toggle/stop).
2. The FynnCloud host acquires the real hardware microphone, camera, or screen share stream in the trusted top-level origin (so the browser permission prompt displays your FynnCloud instance domain cleanly).
3. The host bridges the `MediaStreamTrack`s into the sandboxed iframe over a local **in-browser `RTCPeerConnection` loopback** negotiated over the `MessageChannel` port, letting your app feed the received `MediaStream` directly into LiveKit or P2P WebRTC with sub-millisecond local latency.

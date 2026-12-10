---
title: Quickstart & App Archetypes
description: Understand the 4 FynnCloud app shapes, where persistent app data lives, gateway request flow, and build your first app in 5 minutes.
---

FynnCloud apps are self-contained **HTTP servers** packaged as OCI container images (without local persistent volumes) and described by a **`manifest.json`**. You can write your app in any language or framework — FynnCloud sits in front of it as an authenticating reverse proxy and provides your UI shell, isolated PostgreSQL schema, file & object storage, notifications, and realtime delivery.

## 1. Choose Your App Archetype

Every FynnCloud app fits one (or a combination) of four shapes. Knowing your archetype tells you immediately which `manifest.json` sections you need:

| Archetype | Examples | Manifest Shape | How It Runs |
| :--- | :--- | :--- | :--- |
| **Standalone Web App** | Calendar, Talk | `"ui": { "app_switcher": true }` | Appears in the left App Switcher rail; renders inside a full-canvas sandboxed `<iframe>` next to `AppRail` (your app owns its entire UI and internal sidebar). |
| **Modal File Editor** | draw.io | `"ui": { "app_switcher": false }` + `hooks.file_actions` (`mode: "modal"`, `role: "open"`) + `hooks.new_file` | Hidden from the App Switcher rail; opens in a modal overlay when a user clicks a matching file (including on public share links) or picks your entry in **+ New**. |
| **Background File Action** | Zipper | *(omit `"ui"`)* + `hooks.file_actions` (`mode: "background"`) | No browser UI at all. When a user runs your context-menu action, FynnCloud POSTs directly to your container with a file-confined token. |
| **Headless Protocol Service** | WebDAV | *(omit `"ui"`)* + `gateway.public_paths: ["/"]` | No browser UI. External clients connect through the gateway and your server exchanges FynnCloud App Passwords (`fc_app_*`) for scoped JWTs. |

---

## 2. How Requests & Trust Boundaries Work

Understanding the two sides of a FynnCloud app avoids 90% of common mistakes:

```text
Browser (FynnCloud Web Shell)
  │  Renders your UI in a sandboxed opaque-origin <iframe> next to AppRail
  │  (no cookies, no window.localStorage, no host DOM access)
  │  Exchanges tokens, theme, pickers & events via @fynncloud/app-bridge
  ▼
FynnCloud Server Gateway (/api/apps/:appId/proxy/**)
  ├─ GET/HEAD outside /api/** (UI apps only): served anonymously (HTML/JS/CSS)
  ├─ /api/** and all writes: requires valid user session or AppAccessToken
  ├─ Strips Set-Cookie & Access-Control-*, adds sandbox CSP
  ├─ Injects X-FynnCloud-User-ID, X-FynnCloud-Caller-App, Authorization
  └─ Signs proof: X-FynnCloud-Gateway-Timestamp + X-FynnCloud-Gateway-Signature
  ▼
Your App Container (internal fynncloud-apps-network, read-only rootfs)
  ├─ Serves static frontend (outside /api/**) & your backend API (/api/**)
  ├─ Connects to its isolated PostgreSQL schema via DATABASE_URL
  └─ Calls FynnCloud Core via FYNNCLOUD_API_URL (scoped JWT or App-Secret)
```

Three rules to remember from day one:
1. **Always put your backend routes under `/api/**`**, and your static HTML/JS/CSS outside `/api/**`. The gateway serves static UI files anonymously (because opaque-origin iframes cannot send cookies on initial load) while requiring authentication on `/api/**`. If your UI app also serves anonymous guest pages (such as guest chat/call links at `/p/<appId>/<subroute>`), opt in with `"ui": { "public_pages": true }` and list your guest API routes under `gateway.public_paths` (e.g. `["/api/public/**"]`) — see [Public App Pages](/developer/apps/runtime-and-security/#public-app-pages-pappidsubroute).
2. **Use `fynncloud.fetch()` in the browser.** Calling `fynncloud.fetch('/api/notes')` automatically prefixes `/api/apps/<id>/proxy`, attaches `Authorization: Bearer <token>`, and retries once on `401` after refreshing the token.
3. **Never trust `X-FynnCloud-User-ID` without verifying `X-FynnCloud-Gateway-Signature`** (HMAC-SHA256 using `FYNNCLOUD_APP_SECRET`). See [Authentication & Tokens](/developer/apps/authentication/#5-verifying-gateway-hmac-sha256-identity-signatures).

---

## 3. Where Data Lives (No Local Container Disk)

FynnCloud does not attach persistent volumes to app containers — their root filesystem is read-only and only `/tmp` / `/run` are writable in RAM. Instead, persistent data lives in FynnCloud-managed backing services so your app works identically across AIO, Docker, and multi-replica Kubernetes, with consistent quotas and backups:

| What you need to store | Use this |
| :--- | :--- |
| Structured app data (tables, settings, state) | **Isolated PostgreSQL schema** (`runtime.database: true` → `DATABASE_URL`) — backed up automatically with Core DB |
| User files in Drive | **FynnCloud Files API** (`files:all:*` or `files:selected:*`) |
| **App-managed user blobs** (chat media, uploads) | **Hidden App Attachments** (`files:attachments`) — S3-compatible, counts toward uploader quota, thumbnails & Range streaming included |
| **App-owned non-user assets** (channel icons, shared media, templates) | **App-Owned Object Storage** (`storage:app` → `/api/apps/storage/**`) — stored in Core disk/S3, separate from user Drive quotas (`1 GB` default per app), optional `?process=avatar` 256×256 WebP/PNG normalization |
| Per-browser UI preferences | **`fynncloud.storage`** (namespaced host `localStorage` bridge, max 64 KB/value, 50 keys) |
| Temporary scratch space (ZIP staging, conversions) | **`/tmp`** (`64 MB` writable `tmpfs`, wiped on container restart) |

---

## 4. Build Your First App in 5 Minutes

Here is a complete, working standalone FynnCloud app with zero build step (Node.js 22+).

### Step 1: Create `manifest.json`

```json
{
  "$schema": "https://apps.fynncloud.ch/schemas/app-manifest-v1.json",
  "manifest_version": 1,
  "id": "hello-notes",
  "name": "Hello Notes",
  "version": "1.0.0",
  "description": "Minimal starter app demonstrating App Bridge and gateway auth",
  "author": "Your Name",
  "category": "utilities",
  "icon": "heroicons:document-text-solid",
  "compatibility": {
    "fynncloud": ">=1.0.0 <2.0.0"
  },
  "runtime": {
    "image": "ghcr.io/your-org/app-hello-notes:1.0.0",
    "port": 8080,
    "healthcheck_path": "/health",
    "database": false
  },
  "ui": {
    "app_switcher": true,
    "entrypoint": "/"
  },
  "permissions": ["user:read"]
}
```

### Step 2: Create `server.mjs`

```js
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';

const PORT = Number(process.env.PORT || 3095);
const APP_SECRET = process.env.FYNNCLOUD_APP_SECRET || '';

function verifyGateway(req, pathname) {
  if (!APP_SECRET) return true; // allow unsigned local preview before secret is set
  const ts = String(req.headers['x-fynncloud-gateway-timestamp'] || '');
  const sig = String(req.headers['x-fynncloud-gateway-signature'] || '');
  if (!ts || !sig.startsWith('sha256=')) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300) return false;

  const canonical = [
    ts,
    (req.method || 'GET').toUpperCase(),
    pathname,
    String(req.headers['x-fynncloud-user-id'] || ''),
    String(req.headers['x-fynncloud-caller-app'] || ''),
  ].join('\n');

  const expected =
    'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(canonical, 'utf8').digest('hex');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const html = fs.readFileSync(new URL('./index.html', import.meta.url));

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url || '/', 'http://localhost');

    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    }

    if (pathname === '/api/whoami') {
      if (!verifyGateway(req, pathname)) {
        res.writeHead(401);
        return res.end('Invalid gateway signature');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          userId: req.headers['x-fynncloud-user-id'] || null,
          serverTime: new Date().toISOString(),
        })
      );
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  })
  .listen(PORT, '0.0.0.0', () => console.log(`Listening on http://127.0.0.1:${PORT}`));
```

### Step 3: Create `index.html`

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Hello Notes</title>
    <style>
      body { font-family: system-ui, sans-serif; padding: 2rem; margin: 0; }
      :root.dark body { background: #09090b; color: #f4f4f5; }
      :root.light body { background: #ffffff; color: #18181b; }
    </style>
    <script src="https://cdn.jsdelivr.net/npm/@fynncloud/app-bridge@0.1/dist/app-bridge.global.js"></script>
  </head>
  <body>
    <h1 id="greeting">Connecting to FynnCloud…</h1>
    <pre id="out"></pre>
    <script>
      window.fynncloud.on('init', async (ctx) => {
        document.getElementById('greeting').textContent =
          `Hello, ${ctx.user?.displayName || ctx.user?.username || 'friend'}!`;
        const res = await window.fynncloud.fetch('/api/whoami');
        document.getElementById('out').textContent = JSON.stringify(await res.json(), null, 2);
      });
      window.fynncloud.init();
    </script>
  </body>
</html>
```

### Step 4: Run & Register Locally

1. Start your local FynnCloud stack (for example via `./dev.sh --with-ui` inside `FynnCloud-Backend`, or your local AIO instance with `AIO_ALLOW_HOST_LOOPBACK_DEV=true`).
2. Start your app: `node server.mjs`.
3. In FynnCloud **Admin → Apps → Manual Install** (or `POST /api/admin/apps/install`), paste your `manifest.json` and set **Internal Endpoint** to `http://127.0.0.1:3095` (or `http://host.docker.internal:3095` if `fynncloud-server` runs inside Docker).
4. Copy the generated `app_secret` from the install response and restart your dev server with `FYNNCLOUD_APP_SECRET=<secret> node server.mjs`.
5. Click **Hello Notes** in the left App Switcher rail — your app receives the exact same gateway proxy headers, HMAC signatures, and `@fynncloud/app-bridge` context as in production.

---

## App Store Directory Layout

When you are ready to submit to the official [`FynnCloudProject/apps`](https://github.com/FynnCloudProject/apps) registry, place your store listing files in `apps/<app-id>/`:

```text
apps/<app-id>/
├── manifest.json          # Required: schema-validated app manifest
├── icon.svg               # Required: monochrome glyph using fill="currentColor"
├── README.md              # Required: store listing description
├── hero.png               # Optional (recommended): >= 1280x720 showcase image (.webp/.png/.jpg)
└── gallery/               # Optional: up to 10 screenshots (.webp/.png/.jpg)
```

---

## Next Steps

- Explore every manifest field in [Manifest Reference](/developer/apps/manifest/).
- Learn all four auth flows and copy the TypeScript gateway verifier in [Authentication & Tokens](/developer/apps/authentication/).
- Review all 15 capability scopes in [Permissions & API Allowlist](/developer/apps/permissions/).
- Work with Drive files, room-scoped sharing, or hidden uploads in [File Access, Grants & Attachments](/developer/files/access-and-grants/).
- Integrate native dialogs, pickers, badges, and realtime events in [Frontend App Bridge SDK](/developer/apps/app-bridge/).

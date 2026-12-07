---
title: Architecture & Quickstart
description: How FynnCloud apps run behind the authenticating gateway, local development with ./dev.sh, app directory layout, and registering a dev app.
---

FynnCloud apps are self-contained HTTP servers packaged as OCI container images (any language or framework) paired with a declarative `manifest.json` and—for apps with a web UI—the lightweight **`@fynncloud/app-bridge`** browser library.

## How the App Platform Works

```text
Browser (FynnCloud Host Shell)
  │  renders sandboxed opaque-origin <iframe> (no cookies, no host DOM access)
  │  exchanges typed RPCs & tokens via postMessage (@fynncloud/app-bridge)
  ▼
FynnCloud Server Gateway (/api/apps/:appId/proxy/**)
  ├─ Verifies user session / AppAccessToken / cross-app compatibility.apps
  ├─ Strips Set-Cookie & Access-Control-*, merges sandbox CSP
  ├─ Injects X-FynnCloud-User-ID, X-FynnCloud-Caller-App, Authorization
  └─ Signs identity proof: X-FynnCloud-Gateway-Timestamp + X-FynnCloud-Gateway-Signature
  ▼
App Container (internal apps network: fynncloud-apps-network)
  ├─ Serves static SPA shell (public GET/HEAD outside /api/**) & /api/** routes
  ├─ Connects to its dedicated PostgreSQL schema (DATABASE_URL) & volume (/data)
  └─ Calls FynnCloud Core via FYNNCLOUD_INTERNAL_API_URL (scoped JWT or App-Secret)
```

---

## Local Development (`./dev.sh`)

Clone the official [`FynnCloudProject/apps`](https://github.com/FynnCloudProject/apps) monorepo alongside `FynnCloud-Backend` and `fynncloud-web-svelte`:

```bash
git clone https://github.com/FynnCloudProject/apps.git
cd apps

# Install workspace dependencies (including @fynncloud/app-bridge)
npm install

# Run an app locally with hot-reload wired against your local FynnCloud Server
./dev.sh calendar
```

### App Directory Structure

```text
apps/<app-id>/
├── manifest.json          # Required: schema-validated app manifest (v1)
├── icon.svg               # Required: monochrome glyph using fill="currentColor"
├── hero.png               # Required for App Store: >= 1280x720 showcase image
├── gallery/               # Optional: up to 10 screenshots
├── Dockerfile             # Multi-arch (linux/amd64, linux/arm64), non-root USER
├── src/                   # App backend + frontend source
└── README.md              # Store description
```

### Registering a Dev App in FynnCloud

During development, register your locally running server via `POST /api/apps/install` with an external dev `endpoint` URL (when running `fynncloud-server` in development mode, or with `AIO_ALLOW_HOST_LOOPBACK_DEV=true` in AIO). Your app receives the exact same gateway proxy headers, HMAC signatures, and `@fynncloud/app-bridge` context as in production.

---

## Next Steps

- Declare your app's metadata, UI hooks, and scopes in [Manifest Reference (v1)](/developer/apps/manifest/).
- Verify gateway identity signatures and learn all four auth flows in [Authentication & Tokens](/developer/apps/authentication/).
- Review all 14 capability scopes and the exact `AppAuthorizationPolicy` REST allowlist in [Permissions & API Allowlist](/developer/apps/permissions/).
- Working with Drive files, room-scoped sharing, or hidden chat uploads? Read [File Access, Grants & Attachments](/developer/files/access-and-grants/).
- Wire your web UI into FynnCloud's host shell with [Frontend App Bridge SDK](/developer/apps/app-bridge/).

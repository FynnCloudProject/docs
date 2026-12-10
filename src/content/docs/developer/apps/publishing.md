---
title: Publishing & Catalog CI
description: Prepare, validate, and publish FynnCloud apps to apps.fynncloud.ch, including OCI digest pinning and admin lifecycle endpoints.
---

The official FynnCloud App Store catalog ([`apps.fynncloud.ch`](https://apps.fynncloud.ch)) is generated from the [`FynnCloudProject/apps`](https://github.com/FynnCloudProject/apps) repository using `scripts/build-catalog.js` and `scripts/resolve-image-digest.js`.

## Submission Checklist & Automated CI Validation

Every PR adding or updating `apps/<app-id>/` runs strict automated checks before publishing:

1. **JSON Schema (`app-manifest-v1.json`) validation:**
   - Required fields (`manifest_version: 1`, `id`, `name`, `version`, `category`, `compatibility.fynncloud`, `runtime.image`), strict `additionalProperties: false`, valid kebab-case `id` matching the directory name, strict SemVer `version`, valid permissions from the exact 15 allowed scopes, valid webhook event names, no `:latest` image tag, non-zero `runtime.user` UID/GID.
2. **SDK-vs-`compatibility.fynncloud` check:**
   - CI inspects `@fynncloud/app-bridge` usage (if `package.json` or `index.html` is present) to verify your `compatibility.fynncloud` SemVer range matches the host version required by the SDK version.
3. **Monochrome `icon.svg` validation:**
   - `apps/<app-id>/icon.svg` must be a clean monochrome SVG glyph using `fill="currentColor"` (no embedded raster images, gradients, filters, or multiple hardcoded colors) so it adapts to Light/Dark themes and tinted branding tiles.
4. **Hero showcase image & gallery validation:**
   - Optional `hero.{webp,png,jpg,jpeg}` must be at least **`1280×720`** resolution (recommended `1920×1080`).
   - Optional `gallery/` screenshots (max 10) are validated against `manifest.gallery` if specified.
5. **OCI Image Digest Pinning & Multi-Arch Verification (`resolve-image-digest.js`):**
   - Resolves `runtime.image` against the container registry, verifies **OCI manifest SHA-256** integrity, and checks **multi-architecture (`linux/amd64` + `linux/arm64`)** coverage matching `runtime.architectures`.
   - **Version immutability & tag-drift protection:** CI rejects in-place edits to an already-published `version` and fails pull requests if a pinned tag's upstream digest changed without bumping `version`.

### Local Dry-Run Verification

Before opening a pull request, run the catalog builder locally:

```bash
# Validate manifests, assets, and schemas without requiring already-pushed OCI digests
node scripts/build-catalog.js --dry-run --allow-unresolved-digest

# Full validation including live OCI registry digest & multi-arch resolution
node scripts/build-catalog.js --dry-run
```

---

## Versioning & Upgrade Lifecycle

### SemVer Discipline

- **Patch (`1.0.1`):** Bug fixes, security patches, dependency updates. Never widens `permissions` or `integrations`.
- **Minor (`1.1.0`):** Backward-compatible features or new optional hooks/permissions.
- **Major (`2.0.0`):** Breaking database/API changes or new `compatibility.fynncloud` floor.

### Admin App Lifecycle REST Endpoints

Instance administrators (and the Admin UI at `/admin/apps`) manage installed apps through `/api/admin/apps`:

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/apps` | Public/user listing of healthy, active apps (internal `runtime`, `webhooks`, `gateway`, and `native` sections stripped) |
| `GET /api/apps/:appId/public` | Public metadata (`{ appIdentifier, name, entrypoint, category, supportsMedia }`) for active UI apps opting in via `ui.public_pages: true` (backs `/p/<appId>/<subroute>`) |
| `GET /api/admin/apps` | Admin listing with full manifests, live `health_status`, `compatibility`, `integrations`, and `storage:app` usage/quota summary |
| `GET /api/admin/apps/status` | Check whether container orchestration (`fynncloud-aio` or Docker socket proxy) is configured and reachable |
| `POST /api/admin/apps/install` | Install **or upgrade** an app (`{ manifest, internal_endpoint?, app_secret?, icon_svg?, force?, approve_permission_changes? }`). Returns **`409 Conflict`** on upgrades that widen `permissions` or `integrations` until `approve_permission_changes: true` is sent |
| `POST /api/admin/apps/:appId/start` / `stop` / `restart` | Start, stop, or restart a managed app container without removing its database schema |
| `POST /api/admin/apps/:appId/rotate-secret` | Rotate `FYNNCLOUD_APP_SECRET` (and automatically reprovision managed containers with the new secret) |
| `POST /api/admin/apps/:appId/compatibility` | Toggle admin force-enable override (`{ "force": true \| false }`) for an incompatible app |
| `PATCH /api/admin/apps/:appId/storage-quota` | Override an app's `storage:app` quota (`{ "storage_quota_bytes": null \| 0 \| <bytes> }`; `null` = instance default, `0` = unlimited) |
| `DELETE /api/admin/apps/:appId` | Uninstall the app, remove its container, and (when `?purge_data=true`, default) drop its PostgreSQL schema/role, access scopes, hidden attachments, and `storage:app` objects |

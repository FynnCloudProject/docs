---
title: FynnCloud AIO (Recommended)
description: Deploy and operate the FynnCloud All-In-One supervisor with automatic Caddy HTTPS, optional EuroOffice and LiveKit calling, signed atomic updates, and encrypted backups.
---

**FynnCloud AIO** (`fynncloud-aio`) is the recommended way to self-host FynnCloud on a Linux server. A single lightweight supervisor container manages your entire stack from `/data/stack.yaml`, handles HTTPS certificates via Caddy, runs optional **EuroOffice** (in-browser documents) and **LiveKit** (group audio/video calls) services, runs third-party apps on a dedicated internal apps network, executes encrypted `restic` backups, and applies **cryptographically signed atomic updates** with automatic rollback.

## Prerequisites

- **OS:** 64-bit Linux (`amd64` or `arm64`) with Docker Engine 24+
- **Hardware:** Minimum 2 vCPU / 2 GB RAM for core FynnCloud; add **~1.5 GB RAM** for **EuroOffice**, and **~256 MB RAM** for **LiveKit**
- **DNS:** An `A` / `AAAA` record pointing your domain (e.g. `cloud.example.com`) to the server
- **Firewall Ports:**
  - Direct HTTPS mode (built-in Caddy): `80/tcp` and `443/tcp` (plus `443/udp` for HTTP/3)
  - Reverse-proxy mode (`--behind-proxy`): local port only (`127.0.0.1:11000` by default)
  - Optional LiveKit (`--enable-livekit`): `7882/udp`, `7881/tcp`, and `3478/udp`

---

## Quick Start (`setup`)

Run the interactive setup wizard:

```bash
docker run -it --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v fynncloud_aio_data:/data \
  -v fynncloud_aio_sock:/run/fynncloud-aio \
  ghcr.io/fynncloudproject/aio:stable setup
```

For unattended / automated provisioning, pass flags or `FYNNCLOUD_*` environment variables:

```bash
docker run --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v fynncloud_aio_data:/data \
  -v fynncloud_aio_sock:/run/fynncloud-aio \
  ghcr.io/fynncloudproject/aio:stable setup \
    --domain cloud.example.com \
    --channel stable \
    --enable-office \
    --enable-livekit \
    --non-interactive
```

When `setup` finishes, AIO starts the `fynncloud-aio` supervisor and the full stack (`fynncloud-postgres`, `fynncloud-redis`, `fynncloud-server`, `fynncloud-web`, `fynncloud-proxy`, plus enabled optional components) and prints a one-time **Setup URL** (valid for 30 minutes) to create your first admin account—or restore directly from an existing backup.

:::caution[Subpath defaults for EuroOffice and LiveKit]
By default, AIO serves optional components on **subpaths of your primary domain**:
- **EuroOffice:** `https://<domain>/eurooffice`
- **LiveKit signaling:** `wss://<domain>/livekit`

You do **not** need separate subdomains (`office.cloud.example.com` or `rtc.cloud.example.com`) unless you explicitly configure `components.eurooffice.domain` or `components.livekit.domain` in `/data/stack.yaml`. In `--behind-proxy` mode, forwarding an unconfigured hostname to Caddy returns **`421 Misdirected Request`**. See [Reverse Proxy Setup](/admin/installation/reverse-proxy/).
:::

---

## CLI Subcommands & Options

### `setup` — Fresh Installation

| CLI Flag | Environment Variable | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `--domain`, `-d` | `FYNNCLOUD_DOMAIN` | **Recommended** | `localhost` *(prompted interactively)* | Public domain name (e.g. `cloud.example.com`). Always specify in production. |
| `--behind-proxy` | `FYNNCLOUD_BEHIND_PROXY` | Optional | `false` | Skip automatic Caddy TLS and listen over HTTP for an external reverse proxy. |
| `--http-port` | `FYNNCLOUD_HTTP_PORT` | Optional | `80` *(Caddy)* / `11000` *(`--behind-proxy`)* | Host HTTP port published by `fynncloud-proxy`. |
| `--bind-address` | *(CLI flag only)* | Optional | `0.0.0.0` *(Caddy)* / `127.0.0.1` *(`--behind-proxy`)* | Host IP interface to bind. |
| `--channel` | `FYNNCLOUD_CHANNEL` | Optional | `stable` | Release channel (`stable` or `beta`). |
| `--enable-office` | `FYNNCLOUD_ENABLE_OFFICE` | Optional | `false` | Deploy EuroOffice document server (~1.5 GB RAM). |
| `--enable-livekit` | `FYNNCLOUD_ENABLE_LIVEKIT` | Optional | `false` | Deploy LiveKit media server for group audio/video calls and screen sharing (~256 MB RAM). |
| `--non-interactive` | `FYNNCLOUD_NON_INTERACTIVE` | Optional | `false` | Skip interactive prompts (also enabled automatically when no TTY is attached). |

### `migrate` — Adopt an Existing Docker Compose Deployment

Migrate a standalone FynnCloud Docker Compose stack into AIO without losing data:

```bash
docker run -it --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v fynncloud_aio_data:/data \
  -v fynncloud_aio_sock:/run/fynncloud-aio \
  -v /path/to/compose/.env:/migrate/.env:ro \
  ghcr.io/fynncloudproject/aio:stable migrate --dry-run
```

| CLI Flag | Description |
| :--- | :--- |
| `--env-file <path>` | Path to legacy Compose `.env` (defaults to `/migrate/.env` if mounted) |
| `--compose-project <name>` | Override auto-detected Docker Compose project prefix |
| `--domain`, `-d <host>` | Override auto-detected public domain from `APP_FRONTEND_URL` |
| `--caddy` | Switch ingress to AIO's built-in Caddy HTTPS (`80`/`443`) |
| `--behind-proxy` | Keep using an existing external reverse proxy in front of AIO |
| `--http-port <port>` | Host HTTP port override |
| `--bind-address <ip>` | Host bind IP override |
| `--reuse-volumes` | Mount existing Compose volumes directly in-place instead of copying data (zero extra disk space) |
| `--use-default-images` | Use AIO's default images instead of preserving currently running Compose tags |
| `--dry-run` | Print the full migration plan without stopping containers or modifying files |
| `--yes`, `-y` | Skip interactive confirmation prompts |
| `--force` | Overwrite an existing AIO configuration or non-empty target volumes |

### `upgrade` — Reconcile Stack or Update Supervisor

Reconcile the stack from `/data/stack.yaml` or update the running `fynncloud-aio` supervisor container:

| CLI Flag | Description |
| :--- | :--- |
| `--enable-office` | Enable EuroOffice if not already enabled |
| `--enable-livekit` | Enable LiveKit if not already enabled |
| `--no-pull` | Reconcile using already-present local images without pulling |
| `--handoff-delay <sec>` | Delay in seconds before swapping the supervisor container |

### `serve` & `recovery-kit`

- `serve` — Runs the AIO supervisor daemon (the container's default entrypoint), listening only on a local Unix socket (`/run/fynncloud-aio/aio.sock`) with no TCP ports exposed.
- `recovery-kit` — Prints the instance **Recovery Kit JSON** to stdout from `/data/secrets.json` and `/data/stack.yaml` (required if you disable Recovery Kit export from the Admin UI with `AIO_ALLOW_SOCKET_RECOVERY_KIT=false`).

---

## Security & Network Isolation

### Network Topology

AIO creates **three Docker networks**:

1. **`fynncloud-frontend`** *(bridge)* — Connects Caddy (`fynncloud-proxy`), web frontend, API server, optional EuroOffice, and optional LiveKit signaling.
2. **`fynncloud-backend`** *(internal, no internet access)* — Air-gapped data network for PostgreSQL and Redis.
3. **`fynncloud-apps-network`** *(internal by default, no outbound internet access)* — Dedicated network shared by installed third-party apps, `fynncloud-server`, and PostgreSQL (each app still gets its own isolated PostgreSQL schema/role, and apps cannot reach Redis or the internet).

### Control Plane & Re-Authentication

`fynncloud-server` never mounts `/var/run/docker.sock`. Instead, it sends authenticated requests to `fynncloud-aio` over a local Unix socket, and every privileged action is written to an append-only audit log inside `/data`.

Sensitive actions in **Administration → System**—exporting the **Recovery Kit**, **applying updates**, changing **backup configuration**, and **restoring a backup**—require fresh **Step-Up verification** (Passkey or 2FA code, or password only if neither is set up).

---

## `/data/stack.yaml` Reference

AIO stores your desired stack configuration in `/data/stack.yaml` (inside `fynncloud_aio_data`) and generated secrets separately in `/data/secrets.json` (mode `0600`):

```yaml
# FynnCloud AIO stack configuration
version: "1.0.0"
channel: stable
domain: "cloud.example.com"
maintenance_mode: false
max_body_size_mb: 100

ingress:
  mode: caddy # "caddy" or "behind-proxy"
  bind_address: "0.0.0.0" # defaults to "127.0.0.1" in behind-proxy mode
  http_port: 80 # defaults to 11000 in behind-proxy mode
  https_port: 443
  trusted_proxies: []

components:
  eurooffice:
    enabled: false
    domain: "" # empty => subpath https://<domain>/eurooffice
  livekit:
    enabled: false
    domain: "" # empty => subpath wss://<domain>/livekit
    udp_port: 7882
    tcp_port: 7881
    turn_enabled: true
    turn_udp_port: 3478
    external_ip: "" # empty => auto-detect public IP via STUN

apps_allowed_registries: ["ghcr.io"]

backup:
  enabled: false
  schedule: "0 3 * * *"
  target_type: local # "local", "s3", or "sftp"
  repository: ""
  retention:
    keep_daily: 7
    keep_weekly: 4
    keep_monthly: 6

pinned_images:
  server: "ghcr.io/fynncloudproject/server@sha256:..."
  web: "ghcr.io/fynncloudproject/web@sha256:..."

# Present only when reusing existing volumes (e.g. from `migrate --reuse-volumes`)
volumes:
  postgres: "fynncloud_postgres_data"
  redis: "fynncloud_redis_data"
  server_storage: "fynncloud_server_storage"
  eurooffice_data: "fynncloud_onlyoffice_data"
  eurooffice_log: "fynncloud_onlyoffice_log"
  eurooffice_lib: "fynncloud_onlyoffice_lib"
```

After manually editing `/data/stack.yaml`, click **Reconcile** in **Administration → System** or run `fynncloud-aio upgrade --no-pull`.

---

## Supervisor Environment Variables

All supervisor environment variables below are **Optional**—most installations leave them at their defaults:

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `AIO_DATA_DIR` | Optional | `/data` | Directory for `stack.yaml`, `secrets.json`, audit log, and staging files. |
| `AIO_LISTEN_SOCKET` *(alias `AIO_SOCKET_PATH`)* | Optional | `/run/fynncloud-aio/aio.sock` | Unix socket path shared with `fynncloud-server`. |
| `AIO_DOCKER_SOCKET` *(alias `DOCKER_HOST`)* | Optional | `/var/run/docker.sock` | Docker Engine daemon socket or TCP endpoint. |
| `AIO_SOCKET_GID` | Optional | *(unset)* | Optional group ID applied to the Unix socket for non-root access. |
| `AIO_RELEASE_FEED_URL` | Optional | `https://releases.fynncloud.ch/aio/v1` | Release feed URL (override for private or air-gapped mirrors). |
| `AIO_RELEASE_PUBLIC_KEY_PEM` | Optional | *(built-in official key)* | Custom PEM public key for verifying a private release feed. |
| `AIO_ALLOW_CUSTOM_RELEASE_REPOS` | Optional | `false` | Allow releases referencing container registries outside official defaults. |
| `AIO_ALLOW_UNSIGNED_SUPERVISOR_UPDATE` | Optional | `false` | Allow updating the supervisor without a signed release entry (development only). |
| `AIO_ALLOW_DOWNGRADE` | Optional | `false` | Allow rolling back to an older release version than currently installed. |
| `AIO_ALLOW_HOST_LOOPBACK_DEV` | Optional | `false` | Allow app containers to reach host loopback services during local development. |
| `AIO_ALLOW_WRITABLE_APP_ROOTFS` | Optional | `false` | Relax read-only filesystem enforcement on installed app containers. |
| `AIO_APPS_NETWORK_INTERNAL` | Optional | `true` | Keep `fynncloud-apps-network` internal with no outbound internet access. |
| `AIO_ALLOW_SOCKET_RECOVERY_KIT` | Optional | `true` | Set `false` to disable Recovery Kit export from the Admin UI (CLI `recovery-kit` only). |
| `LOG_LEVEL` | Optional | `info` | Supervisor log verbosity (`debug`, `info`, `warning`, `error`). |

For backups, restore drills, Recovery Kits, and update rollbacks, see [Upgrades, Backups & Recovery](/admin/operations/upgrades-and-backups/).

---
title: Reverse Proxy Setup
description: Production Caddy, Nginx, and Traefik reverse proxy configurations for FynnCloud AIO (--behind-proxy) and Docker Compose.
---

When running FynnCloud behind an existing HTTPS reverse proxy (Nginx, Caddy, Traefik, HAProxy, or Cloudflare Tunnel), your proxy needs to support **large streaming uploads**, **WebSockets** (Talk, LiveKit, EuroOffice), **Server-Sent Events** (live sync, presence, AI streaming), and **forwarded client IPs**.

## Routing Model: Subpaths vs. Custom Subdomains

### FynnCloud AIO (`--behind-proxy`)

When running `fynncloud-aio setup --behind-proxy`, AIO binds its internal Caddy router to `127.0.0.1:11000` (configurable via `--bind-address` and `--http-port`) and routes **everything through one port**:

- `https://cloud.example.com/` → Web UI & API (`/api/*`)
- `https://cloud.example.com/eurooffice/*` → EuroOffice *(default when `components.eurooffice.domain` is empty)*
- `wss://cloud.example.com/livekit/*` → LiveKit signaling *(default when `components.livekit.domain` is empty)*

:::caution[Avoiding `421 Misdirected Request` with AIO]
AIO's internal Caddy enforces strict host matching based on `/data/stack.yaml`:
- If `components.eurooffice.domain` is empty (the default), proxy `cloud.example.com` directly to `127.0.0.1:11000`—EuroOffice is already served at `https://cloud.example.com/eurooffice`. Do **not** proxy a separate `office.cloud.example.com` host to AIO unless you first set `components.eurooffice.domain: "office.cloud.example.com"` in `/data/stack.yaml` and reconcile.
- The same rule applies to `components.livekit.domain`: leave it empty for `wss://cloud.example.com/livekit`, or set it explicitly in `stack.yaml` before proxying a separate `rtc.cloud.example.com` host.
:::

### Standalone Docker Compose

In standalone Docker Compose, `fynncloud-proxy` listens on `${PROXY_PORT:-80}` (serving `/` and `/api/*`), while optional `fynncloud-eurooffice` listens on `${EUROOFFICE_PORT:-8082}`. Proxy either a dedicated subdomain (`office.cloud.example.com` → `127.0.0.1:8082`) or a `/eurooffice` subpath to port `8082`.

---

## Required & Optional Proxy Environment Variables

FynnCloud Server ignores `X-Forwarded-For` and `X-Real-IP` unless the connecting proxy matches **`SERVER_TRUSTED_PROXIES`**. Without it, rate limiting and session logs see your reverse proxy's IP for every user and can throttle everyone at once.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `APP_FRONTEND_URL` | `SERVER_FRONTEND_URL`, `FRONTEND_URL` | **Required** | `https://localhost` | Your public HTTPS origin (e.g. `https://cloud.example.com`). |
| `SERVER_TRUSTED_PROXIES` | `TRUSTED_PROXIES` | **Required behind a proxy** | `""` | Comma-separated proxy IPs/CIDRs (e.g. `127.0.0.1/32,172.16.0.0/12`). In AIO, configure `ingress.trusted_proxies` in `/data/stack.yaml`. |
| `TRUST_CLOUDFLARE_HEADERS` | — | Optional *(Cloudflare only)* | `false` | Set `true` (with Cloudflare CIDRs or your `cloudflared` IP in `SERVER_TRUSTED_PROXIES`) to read client IPs from `CF-Connecting-IP` / `True-Client-IP`. |

---

## Nginx Configuration

Nginx **must** disable both response buffering (`proxy_buffering off;` for live events and AI streaming) **and** request buffering (`proxy_request_buffering off;` so large chunked uploads stream straight through instead of filling Nginx's temporary disk):

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name cloud.example.com;

    ssl_certificate     /etc/letsencrypt/live/cloud.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/cloud.example.com/privkey.pem;

    # Must be >= FynnCloud MAX_BODY_SIZE / STORAGE_MAX_CHUNK_SIZE (default 100m), or 0 for unlimited
    client_max_body_size 0;

    location / {
        proxy_pass http://127.0.0.1:11000; # Use 127.0.0.1:8080 for standalone Compose
        proxy_http_version 1.1;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host  $host;

        # WebSocket upgrades (Talk, LiveKit /livekit, EuroOffice /eurooffice)
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;

        # Critical: stream large uploads and live SSE events without buffering
        proxy_buffering         off;
        proxy_request_buffering off;

        # Long-lived SSE, WebSockets, and slow chunk uploads
        proxy_read_timeout    1800s;
        proxy_send_timeout    1800s;
        proxy_connect_timeout 60s;
    }
}
```

If using standalone Docker Compose with EuroOffice on a separate subdomain (`office.cloud.example.com`):

```nginx
server {
    listen 443 ssl http2;
    server_name office.cloud.example.com;

    ssl_certificate     /etc/letsencrypt/live/office.cloud.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/office.cloud.example.com/privkey.pem;

    client_max_body_size 100m;

    location / {
        proxy_pass http://127.0.0.1:8082;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
        proxy_buffering         off;
        proxy_request_buffering off;
        proxy_read_timeout      3600s;
    }
}
```

---

## Caddy Configuration

Caddy automatically negotiates WebSockets, streams uploads, and manages Let's Encrypt certificates. Set `flush_interval -1` so live Server-Sent Events flush immediately:

```text
cloud.example.com {
    reverse_proxy 127.0.0.1:11000 {
        flush_interval -1
        header_up Host {host}
        header_up X-Forwarded-Proto {scheme}
        header_up X-Real-IP {remote_host}
    }
}
```

For standalone Docker Compose with a separate EuroOffice subdomain:

```text
office.cloud.example.com {
    reverse_proxy 127.0.0.1:8082 {
        flush_interval -1
    }
}
```

---

## Traefik v3 Configuration (Dynamic File Provider)

```yaml
http:
  routers:
    fynncloud:
      rule: "Host(`cloud.example.com`)"
      entryPoints:
        - websecure
      tls:
        certResolver: letsencrypt
      service: fynncloud

  services:
    fynncloud:
      loadBalancer:
        passHostHeader: true
        responseForwarding:
          flushInterval: "-1ms"
        servers:
          - url: "http://127.0.0.1:11000"
```

:::note[LiveKit media ports bypass HTTP reverse proxies]
An HTTP reverse proxy only handles LiveKit's WebSocket signaling (`/livekit` → port `7880`). Real-time audio/video media flows directly over UDP (`7882/udp`), TCP (`7881/tcp`), and built-in TURN (`3478/udp`) to your LiveKit host—make sure those ports are open in your firewall. See [Audio & Video Calls (LiveKit)](/admin/configuration/livekit-rtc/).
:::

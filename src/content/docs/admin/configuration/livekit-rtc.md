---
title: Audio & Video Calls (LiveKit)
description: Set up LiveKit—an optional self-hosted media server for group audio/video calls, screen sharing, and reliable calling behind firewalls in FynnCloud Talk.
---

**LiveKit** is an optional, self-hosted audio and video server that powers scalable calling in **FynnCloud Talk** (and other calling apps).

## Do I Need LiveKit?

FynnCloud works without LiveKit out of the box, so enabling it depends on how your users make calls:

| Capability | Without LiveKit *(default)* | With LiveKit *(recommended for teams)* |
| :--- | :--- | :--- |
| **1:1 & Small Group Calls** | Direct peer-to-peer WebRTC mesh between participants | Routed through your LiveKit server for consistent quality |
| **Larger Group Calls & Screen Sharing** | Each caller uploads directly to every other participant, which quickly saturates upload bandwidth and CPU | Each caller sends one stream to LiveKit, scaling smoothly to larger rooms and screen sharing |
| **Corporate Firewalls & Mobile 4G/5G** | May fail when both callers sit behind strict NAT/firewalls | Built-in **TURN relay** keeps calls working across restrictive corporate and mobile networks |
| **Extra Setup Required** | None | ~256 MB RAM + opening 3 media ports (`7882/udp`, `7881/tcp`, `3478/udp`) |

- **How it works:** Instead of every caller uploading a separate video stream to every other person in a group call, each participant sends a single stream to LiveKit (a *media router*, often called an SFU), which forwards it to everyone else. When strict firewalls block direct connections, LiveKit's built-in **TURN** relay automatically steps in so the call still connects.
- **Security:** Your LiveKit API secret never leaves FynnCloud Server—connected apps only receive short-lived tokens to join authorized call rooms.
- **Automatic fallback:** If LiveKit is disabled (or its credentials are incomplete), FynnCloud Talk automatically falls back to direct peer-to-peer WebRTC (mesh) for both 1:1 and group calls.

---

## Required Firewall Ports

Call signaling uses your normal HTTPS connection (`443/tcp` → LiveKit port `7880`), while live audio and video flow directly to the LiveKit host over UDP and TCP:

| Port | Protocol | Required | Purpose |
| :--- | :---: | :---: | :--- |
| `443` | TCP | **Required** | WebSocket call signaling (`wss://<domain>/livekit` or custom `wss://rtc.example.com`) proxied to port `7880` |
| `7882` | **UDP** | **Required** | Primary real-time audio/video port (must be reachable directly on the server) |
| `7881` | **TCP** | **Required** | Fallback media transport when corporate firewalls block UDP |
| `3478` | **UDP** | **Recommended** | Built-in TURN relay for restrictive mobile (4G/5G) and corporate firewalls |
| `5349` | **TCP** | Optional | Encrypted TURN over TLS (supported by the Kubernetes Helm chart when a TURN domain and TLS secret are configured) |

:::caution[Do not route UDP media through HTTP reverse proxies]
Nginx, Caddy, and Traefik should only proxy the `/livekit` WebSocket signaling path to port `7880`. Ports `7882/udp`, `7881/tcp`, and `3478/udp` must reach LiveKit directly on your server's public IP address.
:::

---

## Option 1: FynnCloud AIO (Zero-Config)

FynnCloud AIO deploys and configures LiveKit (`livekit/livekit-server`, ~256 MB RAM) automatically:

- Pass `--enable-livekit` during `fynncloud-aio setup`, **or**
- Toggle **LiveKit** on later in **Administration → System → Components** (or run `fynncloud-aio upgrade --enable-livekit`).

AIO generates API credentials, publishes ports `7882/udp`, `7881/tcp`, and `3478/udp`, exposes signaling at **`wss://<your-domain>/livekit`** (or a custom subdomain if configured), and configures FynnCloud's LiveKit settings automatically.

### Customizing AIO LiveKit Settings (`/data/stack.yaml`)

```yaml
components:
  livekit:
    enabled: true
    domain: ""         # empty => wss://<domain>/livekit; or e.g. "rtc.example.com"
    udp_port: 7882
    tcp_port: 7881
    turn_enabled: true
    turn_udp_port: 3478
    external_ip: ""    # empty => auto-detect public IP; set explicitly behind 1:1 NAT
```

---

## Option 2: Kubernetes (Helm Chart)

The official Helm chart deploys LiveKit with host networking so audio/video traffic bypasses cluster NAT and active calls drain cleanly during upgrades:

```yaml
livekit:
  enabled: true
  hostNetwork: true
  publicUrl: "" # defaults to wss://<httpRoute hostname>/livekit
  rtc:
    udpPort: 7882
    tcpPort: 7881
    useExternalIP: true
    nodeIP: "" # optional static public IP override
  turn:
    enabled: true
    udpPort: 3478
    domain: "rtc.example.com"
    tlsPort: 5349
    tlsSecretName: "rtc-tls-cert" # optional: enables TURN/TLS on 5349/tcp
  auth:
    existingSecret: "fynncloud-livekit-secret"
    apiKeySecretKey: "livekit-api-key"
    apiSecretSecretKey: "livekit-api-secret"
```

Create the Kubernetes Secret before installing:

```bash
kubectl -n fynncloud create secret generic fynncloud-livekit-secret \
  --from-literal=livekit-api-key="APIfynncloud" \
  --from-literal=livekit-api-secret="$(openssl rand -hex 32)"
```

---

## Option 3: External or Self-Hosted LiveKit

If you use LiveKit Cloud or run LiveKit manually, configure these settings in **Administration → Settings → Real-Time Media (LiveKit)** or via environment variables:

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `LIVEKIT_URL` | `RTC_LIVEKIT_URL` | **Required** | `""` | Browser-facing WebSocket URL (e.g. `wss://rtc.example.com` or `wss://cloud.example.com/livekit`). Leaving this empty disables LiveKit. |
| `LIVEKIT_API_KEY` | `RTC_LIVEKIT_API_KEY` | **Required** | `""` | LiveKit API key matching your LiveKit server config. |
| `LIVEKIT_API_SECRET` | `RTC_LIVEKIT_API_SECRET` | **Required** | `""` | LiveKit API secret *(secret)* (at least 32 characters). |
| `LIVEKIT_INTERNAL_URL` | `RTC_LIVEKIT_INTERNAL_URL` | Optional | `""` | Internal HTTP URL (e.g. `http://fynncloud-livekit:7880`) used by FynnCloud Server for room management to avoid NAT hairpinning. |

### Minimal LiveKit Example

```dotenv
# Required — all three must be set to activate LiveKit
LIVEKIT_URL=wss://rtc.example.com
LIVEKIT_API_KEY=APIfynncloud
LIVEKIT_API_SECRET=replace-with-your-livekit-api-secret

# Optional — recommended when LiveKit shares a private Docker/K8s network
LIVEKIT_INTERNAL_URL=http://fynncloud-livekit:7880
```

---

## Testing & Troubleshooting

Click **Test LiveKit Connection** in **Administration → Settings** to verify that FynnCloud Server can authenticate to your LiveKit server.

- **Missing credentials:** If `LIVEKIT_URL` is set without `LIVEKIT_API_KEY` or `LIVEKIT_API_SECRET`, FynnCloud displays a warning in **Administration → Overview** and calls fall back to direct peer-to-peer mode.
- **Calls connect on Wi-Fi but fail on mobile 4G/5G:** Check that `7882/udp`, `7881/tcp`, and `3478/udp` are open inbound on your server firewall, and if your server is behind cloud NAT, set `external_ip` (AIO) or `nodeIP` (Kubernetes) to its public IPv4 address.

---
title: Push Notifications & PushRelay
description: How encrypted mobile push notifications work, optional FynnCloud Server push overrides, UnifiedPush, and self-hosting PushRelay.
---

Mobile operating systems require Apple APNs or Google Firebase Cloud Messaging (FCM) to wake suspended apps, ring incoming calls, and trigger background file sync. Because self-hosted servers cannot bundle official Apple or Google signing keys, FynnCloud uses a **stateless, zero-knowledge PushRelay** paired with **end-to-end encryption**.

## Privacy & Encryption

Every alert, notification dismissal, and incoming call signal is encrypted on your self-hosted FynnCloud Server using **end-to-end HPKE encryption (X25519 + AES-256-GCM)** to each device's public key before it ever leaves your server:

- **What PushRelay, Apple, and Google see:** Only routing metadata (device token, app topic, urgency, TTL, and an opaque encrypted payload).
- **What stays private:** Sender names, message previews, room titles, links, and notification content. Only the user's device can decrypt them using the private key in its secure keychain.
- **Background file sync wakeups:** Carry no user content—only a wakeup signal telling macOS Finder or the iOS Files app to refresh changes.
- **No relay storage:** The official PushRelay stores nothing on disk and does not log per-request notification traffic.

---

## Default Behavior & Server Overrides

Out of the box, official FynnCloud mobile apps use FynnCloud's hosted stateless relay (`https://push.fynncloud.ch/v1/push`) with **zero configuration required**—your server only needs outbound HTTPS (`443/tcp`) access.

All FynnCloud Server push environment variables below are **Optional** (boot-time; require a server restart):

| Environment Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `PUSH_CORE_GATEWAYS` | Optional | `https://push.fynncloud.ch/v1/push` | Comma-separated allowlisted PushRelay URLs for official core FynnCloud apps. |
| `PUSH_GATEWAY_OVERRIDES` | Optional | `""` | Comma-separated `appId=https://relay.example.com/v1/push` mappings that redirect specific apps (including `core=...` or `talk=...`) to a custom PushRelay. |
| `PUSH_GATEWAY_SECRETS` | Optional | `""` | Comma-separated `https://relay.example.com/v1/push=<secret>` bearer tokens used to authenticate to a private PushRelay. |
| `PUSH_ALLOW_UNIFIEDPUSH` | Optional | `false` | Set `true` to allow Android/open-source clients to register public `https://` UnifiedPush endpoints (delivered directly from FynnCloud Server without PushRelay). |
| `PUSH_CORE_FILEPROVIDER_ENABLED` | Optional | `true` | Enable instant background sync wakeups for macOS Finder and the iOS Files app. Set `false` to disable. |
| `PUSH_CORE_VOIP_ENABLED` | Optional | `false` | Allow VoIP push registrations under the `core` app ID (FynnCloud Talk uses its own `talk` app ID automatically). |

:::note[Outbound push security]
For SSRF protection, FynnCloud only delivers push requests over `https://` to public IP addresses. Private network or loopback push targets are rejected.
:::

---

## Self-Hosting PushRelay

You only need to self-host [`FynnCloudProject/PushRelay`](https://github.com/FynnCloudProject/PushRelay) if you build and sign your own iOS/macOS or Android forks with your own Apple Developer Team ID or Firebase project.

### Container Setup

```yaml
services:
  push-relay:
    image: ghcr.io/fynncloudproject/pushrelay:latest
    restart: unless-stopped
    read_only: true
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    ports:
      - "127.0.0.1:8080:8080"
    env_file:
      - .env
    volumes:
      - ./AuthKey.p8:/run/secrets/apns_auth_key.p8:ro
```

### PushRelay Environment Variables

Configure at least one transport (**Apple APNs**, **Google FCM**, or both).

#### Apple APNs

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `APNS_TEAM_ID` | **Required (APNs)** | — | 10-character Apple Developer Team ID. |
| `APNS_KEY_ID` | **Required (APNs)** | — | 10-character APNs `.p8` Key ID. |
| `APNS_PRIVATE_KEY_PATH` | **Required (APNs)*** | — | Path to your `.p8` key file. *Alternatively supply `APNS_PRIVATE_KEY` (inline PEM) or `APNS_PRIVATE_KEY_BASE64`.* |
| `APNS_ALLOWED_TOPICS` | **At least 1 APNs topic** | — | Comma-separated bundle IDs for standard alerts and background pushes. |
| `APNS_ALLOWED_VOIP_TOPICS` | **At least 1 APNs topic** | — | Comma-separated `*.voip` topics for incoming calls (e.g. `ch.fynncloud.talk.voip`). |
| `APNS_ALLOWED_FILEPROVIDER_TOPICS` | **At least 1 APNs topic** | — | Comma-separated `*.pushkit.fileprovider` topics for Finder/Files sync wakeups. |
| `APNS_ALLOW_SANDBOX` | Optional | `true` | Allow sandbox pushes for Xcode debug builds. |

#### Google FCM (Android)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `FCM_SERVICE_ACCOUNT_PATH` | **Required (FCM)*** | — | Path to your Firebase Service Account JSON file. *Alternatively supply `FCM_SERVICE_ACCOUNT_JSON` or `FCM_SERVICE_ACCOUNT_BASE64`.* |
| `FCM_ALLOWED_TARGETS` | **Required (FCM)** | — | Comma-separated Android package IDs allowed to receive pushes (e.g. `ch.fynncloud.talk`). |

#### Security, Rate Limits & Monitoring

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `RELAY_SHARED_SECRET` | Optional | — | Require `Authorization: Bearer <secret>` on push dispatch endpoints (pair with `PUSH_GATEWAY_SECRETS` on FynnCloud Server). |
| `TRUST_PROXY_HEADERS` | Optional | `false` | Trust `X-Forwarded-For` / `X-Real-IP` for per-IP rate limiting behind a reverse proxy. |
| `RATE_LIMIT_IP_PER_MINUTE` | Optional | `600` | Max requests per minute per client IP (`0` disables). |
| `RATE_LIMIT_TOKEN_PER_MINUTE` | Optional | `120` | Max pushes per minute per device token (`0` disables). |
| `RELAY_MAX_BATCH_SIZE` | Optional | `100` | Maximum notifications accepted per batch request (`1`–`500`). |
| `METRICS_BEARER_TOKEN` | Optional | — | Bearer token enabling Prometheus metrics at `GET /metrics`. |
| `ADMIN_PASSWORD` | Optional | — | Enables the web metrics dashboard at `GET /admin` (minimum **12 characters**); also authorizes `/metrics`. |
| `ADMIN_COOKIE_SECURE` | Optional | `true` | Set `false` only for local HTTP development without TLS. |

### PushRelay Health & Monitoring Endpoints

| Endpoint | Authentication | Purpose |
| :--- | :--- | :--- |
| `GET /health` | None | Reports enabled transports (`apns`, `fcm`) and PushRelay version |
| `GET /v1/info` | None | Reports protocol version, batch limits, and payload size limits |
| `GET /metrics` | `METRICS_BEARER_TOKEN` or `ADMIN_PASSWORD` | Prometheus metrics (`404` unless configured) |
| `GET /admin` | `ADMIN_PASSWORD` | Live in-memory metrics dashboard (`404` unless `ADMIN_PASSWORD` is set) |

Whenever Apple or Google reports an invalid or unregistered device token, PushRelay notifies FynnCloud Server and the stale device is automatically pruned.

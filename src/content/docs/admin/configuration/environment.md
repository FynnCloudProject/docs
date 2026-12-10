---
title: Environment & Settings Reference
description: Complete reference of required and optional FynnCloud Server environment variables, secret files, and dynamic Admin Settings.
---

FynnCloud Server has two layers of configuration:

1. **Boot-Time Environment Variables** — Core infrastructure, encryption keys, database, storage, reverse-proxy trust, and push overrides read when the server starts. Changing these requires restarting `fynncloud-server`.
2. **Dynamic Admin Settings** — Feature settings (branding, SSO, document editing, LiveKit, AI, mail, rate limits, storage policies) that can be edited live in **Administration → Settings** without a restart. Changes apply immediately across all server replicas, and sensitive values are stored encrypted at rest.

:::note[Environment variables override the Admin UI]
If you set the environment variable (or `<KEY>_FILE`) for any dynamic setting, that value takes precedence and locks the field read-only in **Administration → Settings** until the variable is removed.

For developers interested in how settings caching and encryption work internally, see [SettingsService Architecture](/developer/backend/settings-service/).
:::

## Docker & Kubernetes Secret Files (`<KEY>_FILE`)

Every boot-time variable and dynamic setting supports reading its value from a mounted secret file by appending **`_FILE`** to the variable name (trailing whitespace/newlines are trimmed automatically):

```dotenv
AUTH_JWT_SECRET_FILE=/run/secrets/jwt_secret
SECURITY_ENCRYPTION_KEY_FILE=/run/secrets/encryption_key
DATABASE_URL_FILE=/run/secrets/database_url
```

If both `<KEY>` and `<KEY>_FILE` are set, the direct environment variable wins.

---

## Boot-Time Environment Variables

### Core, Security & Licensing

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SECURITY_ENCRYPTION_KEY` | `APP_ENCRYPTION_KEY`, `ENCRYPTION_KEY` | **Required (Always)** | — | Master encryption key protecting 2FA secrets and encrypted Admin Settings at rest. **Must be at least 32 bytes in production** or startup aborts. Generate with `openssl rand -base64 32`. Keep this backed up permanently. |
| `AUTH_JWT_SECRET` | `JWT_SECRET` | **Required (Production)** | Random *(dev only)* | Signing secret for login, app, upload, and share tokens. **Must be at least 32 bytes in production** or startup aborts. Generate with `openssl rand -base64 48`. |
| `ENCRYPTION_PREVIOUS_KEYS` | — | Optional | `""` | Comma-separated previous encryption keys for zero-downtime rotation of `SECURITY_ENCRYPTION_KEY`. See [Rotating Encryption Keys](/admin/operations/upgrades-and-backups/). |
| `SUBSCRIPTION_KEY` | `APP_LICENSE_KEY` | Optional | *(unset)* | Signed subscription key lifting the 10-user free limit. Can also be entered in **Administration → Subscription**. |
| `COOKIE_SECURE` | — | Optional | `true` *(prod)* / `false` *(dev)* | Override the `Secure` attribute on session cookies (`true` / `false`). |
| `COOKIE_DOMAIN` | — | Optional | *(unset)* | Optional `Domain` attribute for session cookies. |

### Networking, Proxies & Upload Limits

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `APP_FRONTEND_URL` | `SERVER_FRONTEND_URL`, `FRONTEND_URL` | **Required (Production)** | `https://localhost` | Public URL of your FynnCloud instance (used for share links, OIDC callbacks, email links, and default CORS origin). |
| `SERVER_TRUSTED_PROXIES` | `TRUSTED_PROXIES` | **Required behind a proxy** | `""` | Comma-separated reverse-proxy IPs/CIDRs (e.g. `127.0.0.1/32,172.16.0.0/12`). Only proxies matching this list may set `X-Forwarded-For` / `X-Real-IP`. |
| `SERVER_CORS_ALLOWED_ORIGINS` | `CORS_ALLOWED_ORIGINS` | Optional | `APP_FRONTEND_URL` | Comma-separated browser origins allowed to call the API. |
| `TRUST_CLOUDFLARE_HEADERS` | — | Optional | `false` | Set `true` (alongside `SERVER_TRUSTED_PROXIES`) to read client IPs from `CF-Connecting-IP` and `True-Client-IP`. |
| `STORAGE_MAX_CHUNK_SIZE` | `MAX_CHUNK_SIZE` | Optional | `100mb` | Maximum size per multipart upload chunk. Keep at least `5mb` when using S3. |
| `MAX_BODY_SIZE` | `SERVER_MAX_BODY_SIZE`, `STORAGE_MAX_BODY_SIZE` | Optional | `STORAGE_MAX_CHUNK_SIZE` (`100mb`) | Global maximum HTTP request body size. |
| `APP_STORAGE_MAX_OBJECT_BYTES` | — | Optional | `50mb` | Maximum size of a single object written via app-owned storage (`storage:app`). |
| `APP_STORAGE_MAX_BYTES_PER_APP` | — | Optional | `1gb` | Default total `storage:app` quota per installed app (overridable per app in Admin → Apps). |

### Database & Redis

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `DATABASE_URL` | — | **Required (Production)** | *(unset)* | PostgreSQL connection URL (e.g. `postgresql://user:pass@host:5432/db?sslmode=require`). Supports standard `sslmode` values (`disable`, `prefer` [default], `require`, `verify-ca`, `verify-full`) with TLS 1.2+. Does not accept `sqlite://`. |
| `REDIS_URL` | — | **Required** | `redis://127.0.0.1:6379` | Redis connection URL. Supports passwords (`redis://:password@host:6379`) and TLS (`rediss://...`). |
| `DATABASE_AUTO_MIGRATE` | `AUTO_MIGRATE` | Optional | `false` | Run pending database migrations automatically on startup (`true` / `false`). Docker Compose enables this; Kubernetes runs a dedicated migration Job instead. |
| `DATABASE_SQLITE_PATH` | `SQLITE_PATH` | Optional | `db.sqlite` | Local SQLite path used only when `DATABASE_URL` is unset (development/testing only; semantic search and multi-replica HA require PostgreSQL). |

### Storage (Local Disk vs. S3)

See [Storage & S3](/admin/configuration/storage-and-s3/) for setup examples and bucket lifecycle recommendations.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `STORAGE_PATH` | `LOCAL_STORAGE_PATH` | Optional *(Local)* | `<workdir>/Storage/` | Local disk directory for uploaded files when `STORAGE_S3_BUCKET` is empty (`/app/Storage/` in containers). |
| `STORAGE_S3_BUCKET` | `S3_BUCKET` | **Required for S3** | *(unset)* | Bucket name. Setting a non-empty value switches FynnCloud from local disk to S3-compatible object storage. |
| `STORAGE_AWS_ACCESS_KEY_ID` | `AWS_ACCESS_KEY_ID` | **Required for S3** | `""` | S3 access key ID. |
| `STORAGE_AWS_SECRET_ACCESS_KEY` | `AWS_SECRET_ACCESS_KEY` | **Required for S3** | `""` | S3 secret access key. |
| `STORAGE_AWS_ENDPOINT` | `AWS_ENDPOINT`, `S3_ENDPOINT` | **Required for non-AWS S3** | `https://s3.amazonaws.com` | Custom S3 endpoint URL (required for Cloudflare R2, MinIO, Hetzner, Backblaze B2, Wasabi, Scaleway). |
| `STORAGE_AWS_REGION` | `AWS_REGION` | Optional | `us-east-1` | S3 region name (use `auto` for Cloudflare R2). |
| `STORAGE_S3_TIMEOUT` | `S3_TIMEOUT` | Optional | `900` | Per-request timeout in seconds for streaming large chunks to S3. |

### App Orchestration, AIO & Internal Overrides

Most deployments do not need to set these manually—FynnCloud AIO configures them automatically.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `AIO_SOCKET_PATH` | — | Managed by AIO | *(unset)* | Path to the AIO supervisor Unix socket (`/run/fynncloud-aio/aio.sock`). Also enables backup write-freeze detection. |
| `AIO_MANAGER_URL` | — | Optional | *(unset)* | Alternative HTTP URL for the AIO manager instead of a Unix socket. |
| `AIO_HMAC_SECRET` | — | Managed by AIO | *(unset)* | Shared secret authenticating server-to-AIO requests. |
| `DOCKER_SOCKET_PROXY_URL` | `APP_DOCKER_SOCKET_PROXY_URL` | Optional | *(unset)* | Docker socket proxy URL for standalone Docker Compose app orchestration (ignored when AIO is active). |
| `DOCKER_APPS_NETWORK` | `APP_DOCKER_NETWORK` | Optional | `fynncloud-apps-network` | Docker network name for standalone Compose app containers. |
| `DOCKER_APPS_SHARED_NETWORK` | — | Optional | `true` | Keep standalone Compose apps on one shared network (`true`), or set `false` to create a separate network per app. |
| `APPS_ALLOWED_REGISTRIES` | — | Optional | *(unset)* | Comma-separated container registry allowlist for installed app images (e.g. `ghcr.io`). |
| `FYNNCLOUD_INTERNAL_API_URL` | `INTERNAL_API_URL` | Optional | Auto-detected | Internal HTTP URL given to installed app containers so they can call FynnCloud Server without external hairpinning. |
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB` | — | Optional | `localhost`, `5432`, `fynncloud` | Fallback PostgreSQL coordinates when provisioning dedicated schemas for installed apps. |
| `POSTGRES_SSLMODE`, `POSTGRES_REQUIRE_SSL` | — | Optional | *(unset)* / `false` | TLS mode appended to provisioned app database connection strings. |
| `DOCS_SERVER_INTERNAL_URL` | — | Optional | *(unset)* | Internal HTTP URL to EuroOffice so FynnCloud Server avoids NAT hairpinning when downloading saved documents. |
| `LDAP_STARTTLS` | — | Optional | `false` | Upgrade plain port `389` LDAP connections with StartTLS when `SSO_LDAP_USE_SSL=false`. |

### Push Notifications & Logging

Mobile push works out of the box with no configuration. See [Push Notifications & PushRelay](/admin/configuration/push-relay/) for details.

| Environment Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `PUSH_CORE_GATEWAYS` | Optional | `https://push.fynncloud.ch/v1/push` | Comma-separated allowlisted PushRelay URLs for official FynnCloud mobile apps. |
| `PUSH_GATEWAY_OVERRIDES` | Optional | `""` | Comma-separated `appId=https://relay.example.com/v1/push` overrides redirecting specific apps (including `core=...`) to your own PushRelay. |
| `PUSH_GATEWAY_SECRETS` | Optional | `""` | Comma-separated `https://relay.example.com/v1/push=<secret>` bearer tokens for private PushRelay instances. |
| `PUSH_ALLOW_UNIFIEDPUSH` | Optional | `false` | Allow clients to register public `https://` UnifiedPush distributor endpoints. |
| `PUSH_CORE_FILEPROVIDER_ENABLED` | Optional | `true` | Enable instant background sync wakeups for macOS Finder and the iOS Files app. |
| `PUSH_CORE_VOIP_ENABLED` | Optional | `false` | Allow VoIP push registrations under the core app ID (Talk uses its own `talk` app ID automatically). |
| `MAIL_DRIVER` | Optional | `default` | Mail transport label (`default` SMTP or `log`). |
| `LOG_FORMAT` | Optional | `text` | Set `json` for structured JSON logs to stdout. |
| `DISABLE_BANNER`, `NO_COLOR` | Optional | *(unset)* | Set to disable the startup banner or colored terminal output. |

---

## Dynamic Admin Settings

All settings below can be edited live in **Administration → Settings** without restarting. Setting any variable here (or its `<KEY>_FILE` counterpart) locks that setting read-only in the Admin UI. Entries marked *(secret)* are stored encrypted at rest when configured via the Admin UI.

### Branding

All branding settings are **Optional**.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `BRANDING_APP_NAME` | `APP_NAME` | Optional | `"FynnCloud"` | Instance display name shown in titles and navigation. |
| `BRANDING_PRIMARY_COLOR` | `PRIMARY_COLOR` | Optional | `"#007bff"` | Theme color preset (`slate`–`rose`) or 3–8 digit hex code. |
| `BRANDING_SHOW_LOGO_AND_NAME` | `SHOW_LOGO_AND_NAME` | Optional | `false` | Display the instance name next to your custom logo. |
| `BRANDING_SVG_COLOR_MODE` | `SVG_COLOR_MODE` | Optional | `"monochrome"` | How custom SVG logos adapt to light/dark themes (`original`, `monochrome`, or `tinted`). |
| `BRANDING_CUSTOM_LOGO_UPDATED_AT` | `CUSTOM_LOGO_UPDATED_AT` | Optional | `""` | Cache-buster timestamp (managed automatically when uploading a logo in Admin Settings). |
| `BRANDING_CUSTOM_LOGO_MIME_TYPE` | `CUSTOM_LOGO_MIME_TYPE` | Optional | `""` | Uploaded logo MIME type (`image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`). |
| `BRANDING_CUSTOM_ICON_UPDATED_AT` | `CUSTOM_ICON_UPDATED_AT` | Optional | `""` | Cache-buster timestamp for custom favicon/icon (managed automatically). |
| `BRANDING_CUSTOM_ICON_MIME_TYPE` | `CUSTOM_ICON_MIME_TYPE` | Optional | `""` | Uploaded icon MIME type (`image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`). |

### Document Editing

See [Document Server (EuroOffice & WOPI)](/admin/configuration/document-server/). Leave `DOCS_SERVER_URL` empty to keep document editing disabled.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `DOCS_SERVER_URL` | `DOCUMENT_SERVER_URL`, `EUROOFFICE_URL` | **Required to enable** | `""` | Public base URL of your EuroOffice or WOPI server. |
| `DOCS_JWT_SECRET` | `EUROOFFICE_JWT_SECRET`, `DOCUMENT_SERVER_JWT_SECRET` | **Required for EuroOffice** | `""` | Shared JWT secret *(secret)* matching EuroOffice's `JWT_SECRET`. Save callbacks fail closed without it. Not used in WOPI mode. |
| `DOCS_PROVIDER` | `OFFICE_PROVIDER` | Optional | `"eurooffice"` | Set `eurooffice` (default) or `wopi` (e.g. Collabora Online). |
| `DOCS_WOPI_PUBLIC_URL` | `WOPI_PUBLIC_URL` | Optional | `APP_FRONTEND_URL` | Public FynnCloud URL the document server calls back to (only needed if different from `APP_FRONTEND_URL`). |

### Audio & Video Calls (LiveKit)

See [Audio & Video Calls (LiveKit)](/admin/configuration/livekit-rtc/). LiveKit is an optional media server for scalable group calls, screen sharing, and reliable calling behind strict firewalls; leave `LIVEKIT_URL` empty to use direct peer-to-peer WebRTC calling instead.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `LIVEKIT_URL` | `RTC_LIVEKIT_URL` | **Required to enable** | `""` | Browser-facing WebSocket URL (`wss://...`). |
| `LIVEKIT_API_KEY` | `RTC_LIVEKIT_API_KEY` | **Required to enable** | `""` | LiveKit API key. |
| `LIVEKIT_API_SECRET` | `RTC_LIVEKIT_API_SECRET` | **Required to enable** | `""` | LiveKit API secret *(secret)*. |
| `LIVEKIT_INTERNAL_URL` | `RTC_LIVEKIT_INTERNAL_URL` | Optional | `""` | Internal HTTP URL (e.g. `http://fynncloud-livekit:7880`) used by FynnCloud Server to avoid NAT hairpinning. |

### Access & Storage Policies

All access and storage policy settings are **Optional**.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `ACCESS_REGISTRATION_ENABLED` | `AUTH_REGISTRATION_ENABLED`, `REGISTRATION_ENABLED` | Optional | `false` | Allow public self-registration on the sign-in page. |
| `STORAGE_TRASH_RETENTION_DAYS` | `TRASH_RETENTION_DAYS` | Optional | `30` | Days deleted files stay in Trash before permanent removal (minimum `1`). |
| `STORAGE_MAX_FILE_VERSIONS` | `MAX_FILE_VERSIONS` | Optional | `30` | Historical versions kept per file (`0`–`500`; `0` disables automatic versioning). |

### Single Sign-On (OIDC, LDAP, Trusted Headers & Group Sync)

See [Single Sign-On (OIDC, LDAP & Headers)](/admin/configuration/sso/) for complete setup examples and reverse-proxy header requirements.

#### OIDC

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SSO_OIDC_ENABLED` | `OIDC_ENABLED` | **Required for OIDC** | `false` | Enable OIDC sign-in. |
| `SSO_OIDC_ISSUER_URL` | `OIDC_ISSUER_URL` | **Required for OIDC** | `""` | Identity provider issuer URL. |
| `SSO_OIDC_CLIENT_ID` | `OIDC_CLIENT_ID` | **Required for OIDC** | `""` | OAuth client ID. |
| `SSO_OIDC_CLIENT_SECRET` | `OIDC_CLIENT_SECRET` | **Required*** | `""` | OAuth client secret *(secret)*; required for confidential clients, optional for public PKCE clients. |
| `SSO_OIDC_PROVIDER_KEY` | `OIDC_PROVIDER_KEY` | Optional | `"main"` | Callback URL slug (`/api/auth/oidc/<key>/callback`). |
| `SSO_OIDC_DISPLAY_NAME` | `OIDC_DISPLAY_NAME` | Optional | `"Single Sign-On"` | Login button label. |
| `SSO_OIDC_SCOPES` | `OIDC_SCOPES` | Optional | `"openid email profile"` | Space-separated OIDC scopes. |
| `SSO_OIDC_GROUPS_CLAIM` | `OIDC_GROUPS_CLAIM` | Optional | `"groups"` | ID token claim containing group names. |

#### LDAP / Active Directory

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SSO_LDAP_ENABLED` | `LDAP_ENABLED` | **Required for LDAP** | `false` | Enable LDAP sign-in. |
| `SSO_LDAP_HOST` | `LDAP_HOST` | **Required for LDAP** | `"localhost"` | Directory hostname. |
| `SSO_LDAP_BASE_DN` | `LDAP_BASE_DN` | **Required for LDAP** | `""` | Base DN for user lookups. |
| `SSO_LDAP_BIND_DN` | `LDAP_BIND_DN` | Conditional | `""` | Service account DN (required unless anonymous search is allowed). |
| `SSO_LDAP_BIND_PASSWORD` | `LDAP_BIND_PASSWORD`, `LDAP_PASSWORD` | Conditional | `""` | Service account password *(secret)*; **required when `SSO_LDAP_BIND_DN` is set**. |
| `SSO_LDAP_PORT` | `LDAP_PORT` | Optional | Auto (`636` / `389`) | Directory port. |
| `SSO_LDAP_USE_SSL` | `LDAP_USE_SSL` | Optional | `true` | Use LDAPS (`ldaps://`). |
| `SSO_LDAP_USER_FILTER` | `LDAP_USER_FILTER` | Optional | `"(uid={username})"` | User search filter. |
| `SSO_LDAP_GROUP_BASE_DN` | `LDAP_GROUP_BASE_DN` | Optional | `""` | Optional base DN for group searches. |
| `SSO_LDAP_GROUP_FILTER` | `LDAP_GROUP_FILTER` | Optional | `""` | Optional custom group search filter. |
| `SSO_LDAP_TRUST_EMAIL` | `LDAP_TRUST_EMAIL` | Optional | `false` | Allow linking existing non-admin local accounts by email. |
| `SSO_LDAP_UUID_ATTRIBUTE` | `LDAP_UUID_ATTRIBUTE` | Optional | `"auto"` | Immutable subject ID attribute (`auto`, `objectguid`, `entryuuid`, etc.). |

#### Trusted Reverse-Proxy Headers

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SSO_HEADER_ENABLED` | `TRUSTED_HEADER_ENABLED` | **Required for Headers** | `false` | Enable Trusted Header authentication. |
| `SSO_HEADER_EMAIL` | `TRUSTED_EMAIL_HEADER` | **Required for Headers** | `""` | HTTP header name carrying user email (e.g. `Remote-Email`). |
| `SSO_HEADER_SECRET` | `TRUSTED_HEADER_SECRET`, `AUTH_TRUSTED_HEADER_SECRET` | **Required for Headers** | `""` | Shared secret *(secret)* sent by your proxy in `X-Auth-Secret` or `X-Proxy-Secret`. Fails closed if unset. |
| `SSO_HEADER_NAME` | `TRUSTED_NAME_HEADER` | Optional | `""` | HTTP header name carrying user display name. |
| `SSO_HEADER_GROUPS` | `TRUSTED_GROUPS_HEADER` | Optional | `""` | HTTP header name carrying comma-separated groups. |
| `SSO_HEADER_ROLE` | `TRUSTED_ROLE_HEADER` | Optional | `""` | HTTP header name carrying user role (`admin` elevates to Administrators). |

#### Shared SSO Provisioning & Group Sync

| Environment Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `SSO_AUTO_PROVISION` | Optional | `true` | Auto-create local accounts on first SSO login. |
| `SSO_USER_SYNC` | Optional | `false` | Periodically sync LDAP users every 15 minutes. |
| `SSO_GROUP_IMPORT` | Optional | `false` | Auto-create local groups matching IdP groups. |
| `SSO_GROUP_AUTO_MATCH` | Optional | `false` | Match incoming groups to existing non-admin local groups. |
| `SSO_GROUP_PREFIX` | Optional | `""` | Prefix prepended to imported group names. |
| `SSO_GROUP_MAP` | Optional | `""` | Explicit `external->local` group mapping rules (`;` or newline separated). |

### AI Assistant & Semantic Search Embeddings

See [AI Assistant, Embeddings & Mail](/admin/configuration/ai-and-mail/).

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `AI_ENABLED` | — | Optional | `true` | Enable Ask AI assistant (Docker Compose defaults this to `false`). |
| `AI_API_URL` | `AI_URL`, `OPENAI_BASE_URL` | **Required for AI** | `https://api.openai.com/v1/chat/completions` | OpenAI-compatible chat completions endpoint. |
| `AI_API_KEY` | `OPENAI_API_KEY` | Conditional | `""` | Bearer API key *(secret)*. **Required** for OpenAI/cloud providers; optional for local Ollama/vLLM. |
| `AI_MODEL` | — | Optional | `"gpt-4o-mini"` | Chat model identifier. |
| `AI_MAX_TOOL_ITERATIONS` | — | Optional | `12` | Maximum tool-calling steps per prompt (`1`–`50`). |
| `AI_EMBEDDING_ENABLED` | `EMBEDDING_ENABLED` | Optional | `true` | Enable semantic search indexing (requires PostgreSQL with `pgvector`). |
| `AI_EMBEDDING_URL` | `EMBEDDING_URL` | **Required for Embeddings** | `"http://localhost:8000"` | OpenAI-compatible embeddings endpoint URL. |
| `AI_EMBEDDING_API_KEY` | `EMBEDDING_API_KEY` | Optional | `""` | Bearer API key *(secret)* if your embeddings endpoint requires auth. |
| `AI_EMBEDDING_MODEL` | `EMBEDDING_MODEL` | Optional | `"jinaai/jina-clip-v2"` | Embedding model identifier. |
| `AI_SEMANTIC_SEARCH_THRESHOLD` | `SEMANTIC_SEARCH_THRESHOLD` | Optional | `0.75` | Minimum similarity score (`0.0`–`1.0`). |

### Rate Limiting

All rate limiting settings are **Optional** (enabled with safe defaults).

| Environment Variable | Aliases | Required | Default | Range |
| :--- | :--- | :---: | :--- | :--- |
| `RATE_LIMIT_ENABLED` | — | Optional | `true` | `true` / `false` |
| `RATE_LIMIT_AUTH` | — | Optional | `10` req/min | `1`–`100000` |
| `RATE_LIMIT_SHARE` | — | Optional | `60` req/min | `1`–`100000` |
| `RATE_LIMIT_API` | — | Optional | `300` req/min | `1`–`100000` |
| `RATE_LIMIT_AI` | `AI_RATE_LIMIT` | Optional | `20` req/min | `1`–`1000` |

### Mail / SMTP

See [AI Assistant, Embeddings & Mail](/admin/configuration/ai-and-mail/). Leave `MAIL_SMTP_HOST` empty if you do not need outbound email.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `MAIL_SMTP_HOST` | `SMTP_HOST` | **Required for Mail** | `""` | SMTP server hostname. Empty disables email delivery. |
| `MAIL_FROM_ADDRESS` | — | **Required for Mail** | `""` | Sender email address (e.g. `noreply@cloud.example.com`). |
| `MAIL_SMTP_USERNAME` | `SMTP_USERNAME` | Conditional | `""` | SMTP username (required if your SMTP server requires authentication). |
| `MAIL_SMTP_PASSWORD` | `SMTP_PASSWORD` | Conditional | `""` | SMTP password *(secret)* (required if your SMTP server requires authentication). |
| `MAIL_SMTP_PORT` | `SMTP_PORT` | Optional | `587` | SMTP port (`1`–`65535`; typically `587` for STARTTLS or `465` for SSL). |
| `MAIL_SMTP_ENCRYPTION` | `SMTP_ENCRYPTION` | Optional | `"starttls"` | Transport encryption: `starttls`, `ssl`, or `none`. |
| `MAIL_FROM_NAME` | — | Optional | `""` | Sender display name (e.g. `FynnCloud`). |

---
title: Maintenance, Jobs & Monitoring
description: Automated background maintenance tasks, CLI tools, Admin Health Alerts, health probes, and subscription limits.
---

FynnCloud runs automated maintenance tasks in the background and surfaces configuration and health diagnostics directly in the Admin UI.

## Automated Scheduled Tasks

You can view the last run time of scheduled tasks—and run supported tasks manually—in **Administration → System / Jobs**:

| Task | Schedule | What It Does |
| :--- | :--- | :--- |
| **Session activity flush** | Every 1 minute | Persists buffered session activity timestamps to PostgreSQL without adding database writes on every request |
| **LDAP directory sync** | Every 15 minutes | Synchronizes LDAP users and groups when LDAP user sync or group import is enabled |
| **Abandoned upload cleanup** | Hourly (`:00`) | Removes incomplete multipart uploads and temporary chunks older than 24 hours (both local disk and S3), and sweeps unreferenced hidden app attachments older than 24 hours |
| **Storage quota reconciliation** | Hourly (`:30`) | Recalculates user storage usage totals across active files, Trash items, and saved file versions |
| **Expired token cleanup** | Daily (`01:00`) | Removes expired login codes, refresh tokens, share tokens, and revoked sessions |
| **Trash cleanup** | Daily (`02:00`) | Permanently deletes items in Trash older than `STORAGE_TRASH_RETENTION_DAYS` (default `30` days). Skips automatically while an AIO backup is running. |
| **Sync log pruning** | Daily (`03:00`) | Removes stale client sync cursors inactive for 90 days and prunes acknowledged sync history older than 365 days |
| **Activity log pruning** | Daily (`03:30`) | Removes file activity audit records older than 180 days |
| **Notification pruning** | Daily (`03:45`) | Removes dismissed or expired app notifications older than 30 days |

## Event-Driven Background Tasks

These tasks run automatically in the background via Redis as users interact with FynnCloud:

- **Semantic search indexing:** Extracts text or image features for uploaded/updated files when embeddings are enabled.
- **Thumbnail generation:** Renders preview thumbnails for uploaded images and media.
- **Email delivery:** Sends share invitations, password resets, and test emails asynchronously with automatic retries.

---

## Maintenance CLI Commands

Run one-off maintenance commands directly on the `fynncloud-server` container (for example, `docker exec fynncloud-server ./FynnCloudServer <command>`):

```bash
# Run pending database migrations non-interactively
./FynnCloudServer migrate -y

# Re-index all eligible files for semantic search
./FynnCloudServer reindex-files

# Generate missing preview thumbnails (add --force to regenerate all thumbnails)
./FynnCloudServer generate-thumbnails
./FynnCloudServer generate-thumbnails --force
```

---

## Admin Health Alerts

FynnCloud continuously checks its runtime configuration and surfaces actionable alerts in **Administration → Overview**:

### Critical Alerts

| Condition | How to Resolve |
| :--- | :--- |
| **Missing JWT secret** | Set a fixed `AUTH_JWT_SECRET` (32+ bytes) so users are not signed out on restart |
| **LDAP Bind DN without password** | Set `SSO_LDAP_BIND_PASSWORD` in Admin Settings or environment variables |
| **Missing S3 credentials** | Set both `STORAGE_AWS_ACCESS_KEY_ID` and `STORAGE_AWS_SECRET_ACCESS_KEY` when `STORAGE_S3_BUCKET` is configured |

### Warning Alerts

| Condition | Scope | What to Check |
| :--- | :---: | :--- |
| **Redis unreachable** | All | Verify Redis is running and `REDIS_URL` is correct (sessions, rate limiting, and jobs degrade without Redis) |
| **OIDC incomplete** | All | Set both `SSO_OIDC_ISSUER_URL` and `SSO_OIDC_CLIENT_ID` |
| **LDAP incomplete** | All | Set both `SSO_LDAP_HOST` and `SSO_LDAP_BASE_DN` |
| **AI assistant incomplete** | All | Set `AI_API_URL` (and `AI_API_KEY` when using OpenAI) |
| **Embeddings incomplete** | All | Set `AI_EMBEDDING_URL` or disable semantic embeddings |
| **LiveKit incomplete** | All | Set both `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` (calls fall back to peer-to-peer until configured) |
| **SQLite in production** | Production | Configure `DATABASE_URL` with PostgreSQL for production reliability and semantic search |
| **Wildcard / empty CORS** | Production | Restrict `SERVER_CORS_ALLOWED_ORIGINS` to your trusted domain(s) |
| **HTTP instead of HTTPS** | Production | Serve FynnCloud over HTTPS and forward `X-Forwarded-Proto: https` from your reverse proxy |
| **Rate limiting disabled** | Production | Re-enable `RATE_LIMIT_ENABLED=true` |
| **`APP_FRONTEND_URL` set to `localhost`** | Production | Update `APP_FRONTEND_URL` to your public HTTPS domain |
| **Subscription in grace period** | All | Renew your expired subscription within the 7-day grace period |
| **User limit reached** | All | Upgrade or install a subscription key to allow more than the current user cap |

### Informational Notices

- **Legacy Docker socket proxy in use:** Shown if third-party apps use `DOCKER_SOCKET_PROXY_URL` instead of FynnCloud AIO.
- **Public self-registration enabled in production:** Shown when `ACCESS_REGISTRATION_ENABLED=true` in production.
- **Default instance name:** Shown while your instance name is still `"FynnCloud"`.

---

## Health Checks, Diagnostics & Logging

- **Liveness probe (`GET /health`):** Unauthenticated endpoint returning `200 OK`—suitable for Docker healthchecks, load balancers, Kubernetes probes, and uptime monitors.
- **Overview metrics:** Live user, group, file, Trash, version, and share totals are visible in **Administration → Overview**.
- **Support bundle (AIO):** Download a redacted host diagnostics bundle (with secrets stripped automatically) from **Administration → System**.
- **Structured JSON logs:** Set `LOG_FORMAT=json` on `fynncloud-server` when shipping logs to Loki, Datadog, Vector, or Elasticsearch.

## Free Tier & Subscriptions

- **Free Tier:** Self-hosted FynnCloud includes all features for up to **10 user accounts** with no license key required.
- **Paid Subscriptions:** Enter a signed subscription key in **Administration → Subscription** (or set `SUBSCRIPTION_KEY`) to raise the user limit.
- **7-Day Grace Period:** If a subscription expires, FynnCloud provides a **7-day grace period** (with an admin warning alert) so you can renew without disrupting active users.

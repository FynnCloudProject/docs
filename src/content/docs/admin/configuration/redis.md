---
title: Redis
description: Configure Redis connectivity, persistence, memory sizing, and security for single-node and multi-replica FynnCloud deployments.
---

Redis is a required runtime dependency of FynnCloud Server. It coordinates fast, shared state across both single-server and multi-replica deployments.

## Configuration

| Environment Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `REDIS_URL` | **Required** | `redis://127.0.0.1:6379` | Redis connection URL. Supports password authentication (`redis://:password@host:6379`) and TLS (`rediss://:password@host:6380`). |

In **FynnCloud AIO**, **Docker Compose**, and the **Helm chart**, Redis is provisioned and wired automatically. You only need to set `REDIS_URL` manually when connecting to an external or managed Redis service.

:::note[Startup retries]
If Redis is still starting up when `fynncloud-server` boots, FynnCloud automatically waits and retries with backoff before starting background job workers and real-time listeners.
:::

---

## What FynnCloud Uses Redis For

- **Active sessions & instant revocation:** Tracks recent session activity and ensures revoked logins stop working immediately across all replicas.
- **Rate limiting:** Enforces per-IP and per-user rate limits consistently across instances.
- **Upload & quota coordination:** Tracks active multipart uploads and reserves storage space so parallel uploads cannot exceed a user's quota.
- **Real-time updates & presence:** Broadcasts file sync events, online status, app notifications, and unread badges to connected browsers.
- **Background jobs:** Queues thumbnail generation, semantic search indexing, and outgoing emails.
- **Live settings sync:** Propagates Admin Settings and SSO changes immediately to every running replica without a restart.

:::caution[Manual database edits to subscriptions]
Subscription status is cached in memory until updated through the Admin UI or a server restart. If you ever modify a subscription record directly in PostgreSQL, restart `fynncloud-server` so all replicas pick up the change.
:::

---

## Persistence by Deployment Method

Redis stores its data on its own persistent volume, separate from PostgreSQL:

| Deployment Method | Persistence Mode | Default Configuration |
| :--- | :--- | :--- |
| **FynnCloud AIO** | RDB snapshots (`dump.rdb`) | Saves snapshots every 60 seconds when at least 1 key changes (`save 60 1`) and on graceful shutdown |
| **Docker Compose** | Append-Only File (AOF) | `redis-server --appendonly yes --requirepass $REDIS_PASSWORD` |
| **Kubernetes (Helm)** | Append-Only File (AOF) | `--appendonly yes` backed by a `5Gi` PersistentVolumeClaim |

---

## Sizing & Security Recommendations

- **Eviction policy:** Keep `maxmemory-policy noeviction` (Redis's default). Eviction policies like `allkeys-lru` can silently drop queued background jobs, active session data, or in-flight upload reservations under memory pressure.
- **Memory allocation:** Allocate at least **256 MB** for small deployments and **512 MB – 1 GB** for busy multi-user instances.
- **Password & network isolation:** Always set a strong Redis password (`--requirepass`) and keep Redis on an internal/private network with no public internet exposure (handled automatically by AIO and Docker Compose, or via Kubernetes NetworkPolicies).
- **Managed Redis (TLS):** When connecting to managed Redis services (such as AWS ElastiCache, Upstash, or Redis Cloud), use the `rediss://` scheme in `REDIS_URL` (e.g. `rediss://:password@host:6380`).

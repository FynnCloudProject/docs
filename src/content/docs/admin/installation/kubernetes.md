---
title: Kubernetes (Helm)
description: Deploy FynnCloud on Kubernetes using the official Helm chart (v0.5.1) with CloudNativePG, Redis, S3, Gateway API, and optional LiveKit calling.
---

The official FynnCloud Helm chart (`charts/fynncloud`, **v0.5.1**) in [`FynnCloud-Infrastructure`](https://github.com/FynnCloudProject/FynnCloud-Infrastructure) deploys FynnCloud Server, the web frontend, Redis, an optional CloudNativePG PostgreSQL cluster, Gateway API (`Gateway` + `HTTPRoute`) routing, S3 object storage, semantic search embeddings, and an optional **LiveKit** server for group audio/video calls.

## Prerequisites

- Kubernetes `1.26+` and Helm `3.12+`
- **CloudNativePG operator** installed in the cluster (if using `cnpg.enabled: true`) or an external PostgreSQL 16+ database with `pgvector` (`cnpg.enabled: false`)
- **Gateway API CRDs + controller** (Envoy Gateway, Cilium, Istio, NGINX Gateway Fabric, or Traefik) — recommended over legacy `Ingress`
- Pre-created Kubernetes Secrets for production JWT, encryption key, and object storage credentials

:::caution[Important caveats in chart v0.5.1]
Review these three items in `charts/fynncloud` v0.5.1 before running `helm install`:
1. **`s3.enabled` defaults to `true` with sample values:** `values.yaml` ships with `s3.enabled: true` and placeholder credentials. **Always** set `s3.enabled: false` (to use PVC storage) or override all `s3.*` values in your own `values-prod.yaml`.
2. **Use Gateway API (`httpRoute.enabled: true`) instead of `ingress.enabled: true`:** In v0.5.1, `templates/ingress.yaml` has a field typo (`server:` instead of `backend:`) on path rules that fails Kubernetes schema validation. Use `httpRoute` or patch the template before enabling Ingress.
3. **External PostgreSQL hostname suffix:** In v0.5.1, `templates/server-deployment.yaml` appends `.fynncloud.svc.cluster.local` to `externalPostgresql.host`. If your database runs outside the `fynncloud` namespace (such as AWS RDS or Cloud SQL), pass `DATABASE_URL` directly via `server.extraEnv` or patch the template.
:::

---

## Pre-Creating Required Secrets

Create a Kubernetes Secret for `server.existingSecret` containing both `jwt-secret` and `encryption-key` (each at least 32 bytes):

```bash
kubectl create namespace fynncloud

kubectl -n fynncloud create secret generic fynncloud-server-secrets \
  --from-literal=jwt-secret="$(openssl rand -base64 48)" \
  --from-literal=encryption-key="$(openssl rand -base64 32)"
```

If using `cnpg.enabled: true`, also create the bootstrap password secret referenced by `cnpg.bootstrap.initdb.secret.name` (`fynncloud-cnpg-initial-password` by default) with `username` and `password` keys.

---

## Production `values-prod.yaml` Example

```yaml
global:
  imagePullSecrets: []
  storageClass: "standard"

cnpg:
  enabled: true
  instances: 3
  sslMode: "require"
  storage:
    size: 20Gi

redis:
  enabled: true
  persistence:
    enabled: true
    size: 5Gi

server:
  replicas: 2
  image:
    repository: ghcr.io/fynncloudproject/server
    tag: "1.0.0"
    pullPolicy: IfNotPresent
  existingSecret: "fynncloud-server-secrets"
  migrate:
    enabled: true
  env:
    APP_FRONTEND_URL: "https://cloud.example.com"
    SERVER_CORS_ALLOWED_ORIGINS: "https://cloud.example.com"
    STORAGE_MAX_CHUNK_SIZE: "100"
    MAX_BODY_SIZE: "100"
  extraEnv:
    - name: SERVER_TRUSTED_PROXIES
      value: "10.0.0.0/8,172.16.0.0/12"
  storage:
    enabled: false # disabled when using S3 across multiple replicas

web:
  replicas: 2
  image:
    repository: ghcr.io/fynncloudproject/web
    tag: "1.0.0"
    pullPolicy: IfNotPresent

s3:
  enabled: true
  bucket: "my-fynncloud-bucket"
  endpoint: "https://s3.eu-central-1.amazonaws.com"
  region: "eu-central-1"
  accessKeyId: "AKIA..."
  secretAccessKey: "..."

httpRoute:
  enabled: true
  hostnames:
    - cloud.example.com
  parentRefs:
    - name: my-gateway
      namespace: gateway-system
      sectionName: https

autoscaling:
  server:
    enabled: true
    minReplicas: 2
    maxReplicas: 8
  web:
    enabled: true
    minReplicas: 2
    maxReplicas: 4

podDisruptionBudget:
  server:
    enabled: true
    minAvailable: 1
  web:
    enabled: true
    minAvailable: 1

livekit:
  enabled: true
  hostNetwork: true
  rtc:
    udpPort: 7882
    tcpPort: 7881
    useExternalIP: true
  turn:
    enabled: true
    udpPort: 3478
    domain: "rtc.example.com"
  auth:
    existingSecret: "fynncloud-livekit-secret"
```

Install or upgrade with Helm:

```bash
helm upgrade --install fynncloud ./charts/fynncloud \
  --namespace fynncloud \
  --create-namespace \
  -f values-prod.yaml
```

---

## Key Chart Values Reference (`v0.5.1`)

| Value Path | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `server.existingSecret` | **Required (Production)** | `""` | Secret containing `jwt-secret` and `encryption-key`. |
| `server.env.APP_FRONTEND_URL` | **Required (Production)** | — | Public URL of your FynnCloud instance. |
| `s3.*` | **Required if `s3.enabled: true`** | `enabled: true` *(placeholder values)* | Override bucket, endpoint, region, and keys—or set `s3.enabled: false` to use PVC storage. |
| `httpRoute.*` | **Required for Gateway API** | `enabled: false` | Routes `/api` → `server`, `/` → `web` (and `/livekit` when LiveKit is enabled). |
| `cnpg.enabled` / `cnpg.instances` | Optional | `true` / `3` | Deploys a CloudNativePG PostgreSQL cluster (`cnpg.storage.size` defaults to `1Gi`; increase for production). |
| `redis.enabled` / `redis.persistence.size` | Optional | `true` / `5Gi` | Runs Redis 7 Alpine with AOF persistence. |
| `externalRedis.{host,port,url}` | Conditional | `""` / `6379` / `""` | Required when `redis.enabled: false`. |
| `server.replicas` | Optional | `1` | Running more than 1 replica across nodes requires shared storage: S3 (`s3.enabled: true`, recommended) or a `ReadWriteMany` PVC (`server.storage.accessMode: ReadWriteMany`). |
| `server.migrate.enabled` | Optional | `true` | Runs database migrations automatically via a pre-upgrade/sync Job. |
| `server.storage.{enabled,size,accessMode}` | Conditional | `true` / `5Gi` / `ReadWriteOnce` | PVC for local storage. Set `enabled: false` when using S3, or `accessMode: ReadWriteMany` for multi-replica without S3. |
| `web.replicas` | Optional | `1` | Number of web frontend pods. |
| `autoscaling.{server,web}.enabled` | Optional | `false` | HorizontalPodAutoscaler (CPU / memory). |
| `podDisruptionBudget.{server,web}.enabled` | Optional | `false` | Protects availability during node drains. |
| `networkPolicy.enabled` | Optional | `false` | Restricts pod-to-pod traffic inside the namespace. |
| `embeddings.{enabled,url,model,existingSecret}` | Optional | `false` / `""` / `jinaai/jina-clip-v2` | Wires an OpenAI-compatible semantic search embeddings service. |
| `livekit.enabled` / `livekit.hostNetwork` | Optional | `false` / `true` | Runs LiveKit with host networking and graceful call draining so media traffic bypasses cluster NAT. |

For LiveKit firewall ports and setup details, see [Audio & Video Calls (LiveKit)](/admin/configuration/livekit-rtc/).

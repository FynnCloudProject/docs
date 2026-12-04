---
title: Storage & S3
description: Configure local disk storage or S3-compatible object storage, file versioning limits, trash retention, and storage quota tiers.
---

FynnCloud supports two file storage backends chosen automatically at startup:

- **Local / Shared Filesystem** *(default)* — Best for single-server deployments (AIO or Docker Compose).
- **S3-Compatible Object Storage** — Recommended for multi-replica deployments, Kubernetes clusters, or offloading large media libraries.

---

## Local Filesystem Storage

When `STORAGE_S3_BUCKET` is not set, FynnCloud stores uploaded files on disk.

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `STORAGE_PATH` | `LOCAL_STORAGE_PATH` | Optional | `/app/Storage/` *(containers)* | Directory where user files, thumbnails, and temporary upload chunks are stored. |

### Directory Layout

Files are organized per user using opaque UUID filenames (protecting against filename encoding issues and path traversal):

```text
<STORAGE_PATH>/
├── <userUUID>/
│   ├── <fileUUID>                                # Active file or saved historical version
│   └── _system/
│       ├── chunks/<fileID>/<uploadID>/part_<N>   # In-progress multipart upload chunks
│       └── thumbnails/...                        # Generated image/media previews
└── ...
```

- **AIO & Docker Compose:** Mount a persistent Docker volume (`fynncloud_server_storage` / `server_storage`) or host directory to `/app/Storage`.
- **Multi-replica deployments:** Multiple `fynncloud-server` instances must share the same underlying storage—either **S3-compatible object storage** (recommended) or a shared POSIX filesystem mounted with **`ReadWriteMany` (RWX)** (such as NFS, CephFS, Longhorn RWX, or EFS). A standard `ReadWriteOnce` (RWO) block volume only supports a single replica.

---

## S3-Compatible Object Storage

Setting `STORAGE_S3_BUCKET` switches FynnCloud to S3-compatible object storage, supporting **AWS S3**, **Cloudflare R2**, **Hetzner Object Storage**, **MinIO**, **Wasabi**, **Scaleway**, and **Backblaze B2**.

### Environment Variables

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `STORAGE_S3_BUCKET` | `S3_BUCKET` | **Required** | *(unset)* | Target bucket name. Enables S3 storage when non-empty. |
| `STORAGE_AWS_ACCESS_KEY_ID` | `AWS_ACCESS_KEY_ID` | **Required** | `""` | S3 / IAM access key ID. |
| `STORAGE_AWS_SECRET_ACCESS_KEY` | `AWS_SECRET_ACCESS_KEY` | **Required** | `""` | S3 / IAM secret access key. |
| `STORAGE_AWS_ENDPOINT` | `AWS_ENDPOINT`, `S3_ENDPOINT` | **Required for non-AWS** | `https://s3.amazonaws.com` | S3 endpoint URL. Required for Cloudflare R2, MinIO, Hetzner, Backblaze B2, Wasabi, and Scaleway. |
| `STORAGE_AWS_REGION` | `AWS_REGION` | Optional | `us-east-1` | Bucket region (`auto` for Cloudflare R2). |
| `STORAGE_S3_TIMEOUT` | `S3_TIMEOUT` | Optional | `900` | Per-request timeout in seconds (15-minute default accommodates large streaming uploads over slow connections). |

### Example S3 Configuration

```dotenv
# Required
STORAGE_S3_BUCKET=my-fynncloud-bucket
STORAGE_AWS_ACCESS_KEY_ID=AKIA...
STORAGE_AWS_SECRET_ACCESS_KEY=your-secret-access-key

# Required for non-AWS S3 providers (optional for AWS S3)
STORAGE_AWS_ENDPOINT=https://s3.eu-central-1.amazonaws.com

# Optional
STORAGE_AWS_REGION=eu-central-1
STORAGE_S3_TIMEOUT=900
```

:::tip[Minimum chunk size for S3]
S3 requires every multipart upload part (except the last) to be at least **5 MiB**. FynnCloud's default `STORAGE_MAX_CHUNK_SIZE=100mb` satisfies this automatically—do not set `STORAGE_MAX_CHUNK_SIZE` below `5mb` when using S3.
:::

### Recommended Bucket Lifecycle Rule

Although FynnCloud automatically cleans up abandoned multipart uploads older than 24 hours, add a bucket lifecycle rule to **abort incomplete multipart uploads after 2 days** as extra protection against orphaned storage charges.

---

## File Versioning & Trash Retention

Both settings can be edited live in **Administration → Settings → Storage**, or locked via environment variables:

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `STORAGE_MAX_FILE_VERSIONS` | `MAX_FILE_VERSIONS` | Optional | `30` | Maximum historical versions retained per file (`0`–`500`). Older versions beyond the cap are pruned automatically. **Set `0` to disable automatic versioning.** |
| `STORAGE_TRASH_RETENTION_DAYS` | `TRASH_RETENTION_DAYS` | Optional | `30` | Days deleted items remain in Trash before nightly permanent removal (minimum `1`). |

---

## Storage Quotas & Tiers

Create reusable **Storage Tiers** in **Administration → Storage Tiers** and assign them to individual users or groups (including the built-in `All Users` group):

- **Precedence:** A tier assigned directly to a user overrides group tiers. Otherwise, a user receives the **largest quota limit** among all groups they belong to.
- **Parallel upload protection:** FynnCloud reserves upload space atomically in Redis before writing data, preventing concurrent uploads from exceeding a user's limit.
- **What counts toward quota:** Active files, **items in Trash**, and **saved file versions** all count toward a user's storage usage. Usage totals are also reconciled automatically every hour.

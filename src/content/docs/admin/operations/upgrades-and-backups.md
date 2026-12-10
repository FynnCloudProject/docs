---
title: Upgrades, Backups & Recovery
description: Run encrypted restic backups, export Recovery Kits, apply signed atomic updates with rollback, and recover from server loss.
---

This guide covers automated backups, disaster recovery, safe upgrades, and encryption key rotation for **FynnCloud AIO** and **Docker Compose / Kubernetes**.

---

## FynnCloud AIO: Encrypted Backups

AIO integrates **`restic`** directly so backups are encrypted client-side, deduplicated, and consistent across PostgreSQL and uploaded files.

### Supported Backup Targets

Configure backups in **Administration → System → Backups** (requires Step-Up verification):

- **`local`** — Local path or mounted external/NFS drive on the host
- **`s3`** — Any S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, Hetzner Object Storage, MinIO, Wasabi)
- **`sftp`** — Remote SFTP server (such as Hetzner Storage Box)

### How Consistent Backups Work

1. **Brief Write-Freeze:** While taking a snapshot, FynnCloud temporarily pauses write operations (returning `503 Service Unavailable` with `Retry-After: 5` on file/database writes) and skips nightly trash cleanup, while read access stays available.
2. **Complete Snapshot:** AIO captures a consistent PostgreSQL dump (including `public` and all isolated `app_*` schemas & roles), `/data/stack.yaml`, and all user files, app attachments, and saved versions (`fynncloud_server_storage`) into a single encrypted `restic` snapshot.
3. **Resume & Retention Cleanup:** Write access resumes immediately after the snapshot finishes, and older snapshots are pruned according to your retention settings (defaults: `7` daily, `4` weekly, `6` monthly).
4. **Automated Weekly Verification:** AIO automatically runs a weekly integrity check (`restic check --read-data-subset=5%`) to catch corrupted backup data early. You can also run **Verify Backup Drill** anytime from **Administration → System → Backups**.

---

## The Recovery Kit (Store Off-Server!)

Every AIO installation has a **Recovery Kit** JSON file containing the keys required to decrypt backups and restore your instance onto a new server if your host is lost:

- Export it in **Administration → System → Export Recovery Kit** (requires Step-Up verification), **or**
- Export it from the server CLI (required if `AIO_ALLOW_SOCKET_RECOVERY_KIT=false`):

```bash
docker exec fynncloud-aio fynncloud-aio recovery-kit > fynncloud-recovery-kit.json
chmod 600 fynncloud-recovery-kit.json
```

:::danger[Save your Recovery Kit in a password manager or offline vault]
Without **`SECURITY_ENCRYPTION_KEY`** and **`RESTIC_PASSWORD`** from your Recovery Kit, encrypted backup snapshots cannot be decrypted and existing user 2FA secrets and encrypted Admin Settings cannot be recovered. **Never keep the Recovery Kit only on the server you are backing up.**
:::

### Disaster Recovery on a New Server

1. Install Docker on the new server and run `fynncloud-aio setup --domain cloud.example.com`.
2. Open the printed **Setup URL** (before creating any users).
3. Select **Restore from Backup**, enter your backup repository credentials and Recovery Kit keys, pick a snapshot, and confirm.
4. AIO restores PostgreSQL, user files, installed app data, and `stack.yaml`, then starts the stack with all accounts, files, share links, 2FA enrollments, and installed apps intact.

You can also roll back a running instance to an earlier snapshot from **Administration → System → Backups → Restore** (requires Step-Up verification).

---

## FynnCloud AIO: Signed Atomic Updates & Rollback

### Signed Release Feeds

AIO checks its configured release feed (`stable` or `beta`) for cryptographically signed release manifests where every container image is pinned by immutable `@sha256:` digest.

- **Air-gapped / private mirrors:** Override `AIO_RELEASE_FEED_URL`, provide your signing public key via `AIO_RELEASE_PUBLIC_KEY_PEM`, and set `AIO_ALLOW_CUSTOM_RELEASE_REPOS=true` when serving images from a private registry.
- **Downgrade protection:** Installing an older version than currently running is blocked by default unless `AIO_ALLOW_DOWNGRADE=true`.

### Atomic Updates & Automatic Rollback

When you click **Apply Update** in **Administration → System** (requires Step-Up verification):

1. AIO verifies the release signature and pre-pulls all digest-pinned container images.
2. AIO saves a snapshot of the current working configuration, recreates containers in dependency order, and monitors health checks.
3. If the server, web frontend, or proxy fails its health check, AIO **automatically rolls back** to the previous working images.

### Updating the AIO Supervisor

When a new version of `fynncloud-aio` itself is available, click **Update Supervisor** in **Administration → System** (or run `fynncloud-aio upgrade`). AIO launches a short-lived helper container that pulls the verified image, replaces `fynncloud-aio` while preserving `/data` and socket mounts, confirms the new supervisor starts cleanly, and removes itself.

---

## Manual Backups & Upgrades (Docker Compose)

### Backing Up Docker Compose

```bash
# 1. Dump PostgreSQL database
docker exec fynncloud-db pg_dump -U fynncloud -Fc fynncloud > fynncloud_$(date +%F).dump

# 2. Back up .env (contains SECURITY_ENCRYPTION_KEY & AUTH_JWT_SECRET!)
cp .env fynncloud_env_$(date +%F).bak

# 3. Back up server_storage volume (if using local disk instead of S3)
docker run --rm \
  -v fynncloud_server_storage:/source:ro \
  -v "$(pwd)":/backup \
  alpine tar czf /backup/storage_$(date +%F).tar.gz -C /source .
```

### Upgrading Docker Compose

1. Take a fresh database backup first.
2. Update `SERVER_IMAGE` and `WEB_IMAGE` tags in `.env` (or pull latest tags).
3. Pull and restart containers:

```bash
docker compose pull
docker compose up -d
```

Database migrations run automatically on startup when `DATABASE_AUTO_MIGRATE=true` (the Compose default). If `DATABASE_AUTO_MIGRATE=false`, run `docker compose run --rm server ./FynnCloudServer migrate -y` before starting the updated server.

---

## Rotating `SECURITY_ENCRYPTION_KEY` Without Downtime

To rotate `SECURITY_ENCRYPTION_KEY` without breaking existing user 2FA enrollments or encrypted Admin Settings:

1. Move your current `SECURITY_ENCRYPTION_KEY` value into `ENCRYPTION_PREVIOUS_KEYS` (comma-separated if keeping multiple older keys).
2. Generate a new 32+ byte key (`openssl rand -base64 32`) and set it as `SECURITY_ENCRYPTION_KEY`.
3. Restart `fynncloud-server`. FynnCloud continues decrypting existing records using `ENCRYPTION_PREVIOUS_KEYS` while encrypting all newly saved secrets with the new primary key.

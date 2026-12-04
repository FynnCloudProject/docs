---
title: Document Server (EuroOffice & WOPI)
description: Configure EuroOffice or a WOPI-compatible office server for collaborative in-browser document editing.
---

FynnCloud supports collaborative in-browser editing for documents, spreadsheets, and presentations (`.docx`, `.doc`, `.odt`, `.txt`, `.md`, `.xlsx`, `.xls`, `.ods`, `.pptx`, `.ppt`, `.odp`) via two modes:

- **`eurooffice` *(default, recommended)*** — Native integration with **EuroOffice Document Server**, secured with a shared JWT secret for both editor sessions and save callbacks.
- **`wopi`** — Standard WOPI integration for Collabora Online (CODE) or ONLYOFFICE in WOPI mode.

Document editing is disabled until you configure a document server URL.

---

## Environment Variables & Settings

All settings below (except `DOCS_SERVER_INTERNAL_URL`) can be configured live in **Administration → Settings → Document Editing** or locked via environment variables:

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `DOCS_SERVER_URL` | `DOCUMENT_SERVER_URL`, `EUROOFFICE_URL` | **Required** | `""` | Public base URL of your document server (browser-reachable). Leaving this empty disables document editing. |
| `DOCS_JWT_SECRET` | `EUROOFFICE_JWT_SECRET`, `DOCUMENT_SERVER_JWT_SECRET` | **Required for EuroOffice** | `""` | Shared secret *(secret)* matching EuroOffice's `JWT_SECRET`. Save callbacks fail closed if unset. Not used in `wopi` mode. |
| `DOCS_PROVIDER` | `OFFICE_PROVIDER` | Optional | `"eurooffice"` | Set `eurooffice` (default) or `wopi` (required when connecting Collabora Online or another WOPI host). |
| `DOCS_WOPI_PUBLIC_URL` | `WOPI_PUBLIC_URL` | Optional | `APP_FRONTEND_URL` | Public FynnCloud base URL the document server uses to fetch and save files. Only needed if different from `APP_FRONTEND_URL`. |
| `DOCS_SERVER_INTERNAL_URL` *(boot-only)* | — | Optional | *(unset)* | Boot-time environment variable (requires restart). Internal HTTP URL from FynnCloud Server to EuroOffice (e.g. `http://fynncloud-eurooffice:80`) to avoid NAT hairpinning. |

---

## Option 1: FynnCloud AIO (Zero-Config)

The simplest way to enable document editing is through **FynnCloud AIO**:

- Pass `--enable-office` during `fynncloud-aio setup`, **or**
- Toggle **EuroOffice** on later from **Administration → System → Components** (or run `fynncloud-aio upgrade --enable-office`).

AIO automatically starts EuroOffice (~1.5 GB RAM), exposes it at **`https://<your-domain>/eurooffice`** (no extra subdomain needed unless you set `components.eurooffice.domain` in `/data/stack.yaml`), generates a strong shared JWT secret, and configures FynnCloud's document editing settings for you.

---

## Option 2: Docker Compose or External EuroOffice

When running EuroOffice via Docker Compose (`docker compose --profile office up -d`) or on a separate host:

1. Enable JWT on EuroOffice with a shared secret:

   ```dotenv
   WOPI_ENABLED=true
   JWT_ENABLED=true
   JWT_SECRET=<same-secret-as-DOCS_JWT_SECRET>
   ```

2. Configure FynnCloud in **Administration → Settings → Document Editing** or via environment variables:

   ```dotenv
   # Required for EuroOffice
   DOCS_SERVER_URL=https://office.cloud.example.com
   DOCS_JWT_SECRET=<same-secret-as-JWT_SECRET>

   # Optional
   DOCS_PROVIDER=eurooffice
   DOCS_SERVER_INTERNAL_URL=http://fynncloud-eurooffice:80
   ```

### Avoiding NAT Hairpinning

In many homelab and cloud VPC setups, containers cannot connect out to the server's own public domain (`https://cloud.example.com/eurooffice`). Setting **`DOCS_SERVER_INTERNAL_URL`** (e.g. `http://fynncloud-eurooffice:80`) keeps advertising the public `DOCS_SERVER_URL` to user browsers while routing server-to-document-server downloads over the internal Docker or cluster network.

---

## Option 3: WOPI Server (Collabora Online / CODE)

To connect Collabora Online or another WOPI-compliant office server:

1. Configure FynnCloud in **Administration → Settings → Document Editing** or via environment variables:

   ```dotenv
   # Required for WOPI
   DOCS_PROVIDER=wopi
   DOCS_SERVER_URL=https://collabora.example.com

   # Optional (defaults to APP_FRONTEND_URL)
   DOCS_WOPI_PUBLIC_URL=https://cloud.example.com
   ```

2. Add your FynnCloud domain (`cloud.example.com`) as an allowed WOPI host in Collabora's configuration (`aliasgroup1` / `coolwsd.xml`).
3. FynnCloud automatically fetches and caches the WOPI discovery configuration from `DOCS_SERVER_URL` and refreshes it whenever the URL changes.

---

## How Saving & Versioning Works

When a user opens a document, FynnCloud checks their permissions (supporting signed-in users as well as collaborative public links) and issues a short-lived signed editing session. When edits are saved, FynnCloud verifies the document server's signed callback and automatically stores the previous file as a version snapshot (when file versioning is enabled).

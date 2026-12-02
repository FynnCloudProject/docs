# FynnCloud Documentation

Official documentation portal for [FynnCloud](https://fynncloud.ch), published at **[docs.fynncloud.ch](https://docs.fynncloud.ch)** via Astro Starlight and GitHub Pages.

## Structure

Documentation is organized into three independent manuals, each with its own sidebar topic:

```text
src/content/docs/
├── index.mdx        # Landing hub (User / Admin / Developer manuals)
├── user/            # User Manual — files, sharing, EuroOffice, WebDAV, Apple apps, security
├── admin/           # Admin Manual — AIO, Docker Compose, Helm, SSO, Redis, S3, operations
└── developer/       # Developer Manual — App Platform, manifest, App Bridge, REST API
```

## Local Development

```bash
npm install
npm run dev
```

Preview a production build (including the Pagefind search index and broken-link checks):

```bash
npm run build
npm run preview
```

## URL Stability Policy

Published documentation URLs are treated as a public API because FynnCloud's web UI, `fynncloud-aio`, and App Store link directly to specific pages.

- Avoid moving or renaming published Markdown files unless necessary.
- Whenever a page **is** moved or renamed, add an entry in `redirects` inside [`astro.config.mjs`](astro.config.mjs).
- `starlight-links-validator` runs automatically during `npm run build` and fails CI on broken internal links.
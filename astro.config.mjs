// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import starlight from '@astrojs/starlight';
import starlightSidebarTopics from 'starlight-sidebar-topics';
import starlightLinksValidator from 'starlight-links-validator';

// https://astro.build/config
export default defineConfig({
  site: 'https://docs.fynncloud.ch',
  output: 'static',
  // Treat published doc URLs like a public API: add a redirect here whenever
  // a page is moved or renamed so in-app links and bookmarks keep working.
  redirects: {},
  integrations: [
    starlight({
      title: 'FynnCloud Docs',
      description:
        'Official documentation for FynnCloud — User Manual, Administration Manual, and App & API Developer Manual.',
      favicon: '/favicon.svg',
      customCss: ['./src/styles/custom.css'],
      components: {
        SiteTitle: './src/components/SiteTitle.astro',
        Header: './src/components/Header.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
        Hero: './src/components/Hero.astro',
      },
      editLink: {
        baseUrl: 'https://github.com/FynnCloudProject/docs/edit/main/',
      },
      lastUpdated: true,
      head: [
        {
          tag: 'meta',
          attrs: {
            name: 'color-scheme',
            content: 'light dark',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'apple-mobile-web-app-title',
            content: 'FynnCloud Docs',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'icon',
            href: '/favicon.ico',
            sizes: '48x48',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'icon',
            type: 'image/png',
            href: '/favicon-96x96.png',
            sizes: '96x96',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'icon',
            type: 'image/png',
            href: '/favicon-32x32.png',
            sizes: '32x32',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'icon',
            type: 'image/png',
            href: '/favicon-16x16.png',
            sizes: '16x16',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'apple-touch-icon',
            sizes: '180x180',
            href: '/apple-touch-icon.png',
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:site_name',
            content: 'FynnCloud Documentation',
          },
        },
      ],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/FynnCloudProject',
        },
        {
          icon: 'puzzle',
          label: 'App Store',
          href: 'https://apps.fynncloud.ch',
        },
        {
          icon: 'external',
          label: 'fynncloud.ch',
          href: 'https://fynncloud.ch',
        },
      ],
      plugins: [
        starlightSidebarTopics([
          {
            label: 'User Manual',
            id: 'user',
            link: '/user/',
            icon: 'open-book',
            items: [
              { label: 'Overview', slug: 'user' },
              {
                label: 'Everyday Workflows',
                items: [
                  { label: 'Files & Sharing', slug: 'user/files-and-sharing' },
                  { label: 'Document Editing', slug: 'user/document-editing' },
                  { label: 'Apps & Network Drives', slug: 'user/apps-and-webdav' },
                ],
              },
              {
                label: 'Apps & Security',
                items: [
                  { label: 'Desktop & Mobile Apps', slug: 'user/mobile-and-desktop' },
                  { label: 'Account, Security & AI', slug: 'user/account-and-security' },
                ],
              },
            ],
          },
          {
            label: 'Admin Manual',
            id: 'admin',
            link: '/admin/',
            icon: 'setting',
            items: [
              { label: 'Overview', slug: 'admin' },
              {
                label: 'Installation',
                items: [
                  { label: 'FynnCloud AIO (Recommended)', slug: 'admin/installation/aio' },
                  { label: 'Docker Compose', slug: 'admin/installation/docker-compose' },
                  { label: 'Kubernetes (Helm)', slug: 'admin/installation/kubernetes' },
                  { label: 'Reverse Proxy Setup', slug: 'admin/installation/reverse-proxy' },
                ],
              },
              {
                label: 'Configuration',
                items: [
                  { label: 'Environment & Settings Reference', slug: 'admin/configuration/environment' },
                  { label: 'Storage & S3', slug: 'admin/configuration/storage-and-s3' },
                  { label: 'Redis Architecture', slug: 'admin/configuration/redis' },
                  { label: 'Single Sign-On (OIDC, LDAP & Headers)', slug: 'admin/configuration/sso' },
                  { label: 'Document Server (EuroOffice & WOPI)', slug: 'admin/configuration/document-server' },
                  { label: 'LiveKit WebRTC SFU & TURN', slug: 'admin/configuration/livekit-rtc' },
                  { label: 'Push Notifications & PushRelay', slug: 'admin/configuration/push-relay' },
                  { label: 'AI, Embeddings & Mail', slug: 'admin/configuration/ai-and-mail' },
                ],
              },
              {
                label: 'Operations',
                items: [
                  { label: 'Upgrades, Backups & Recovery', slug: 'admin/operations/upgrades-and-backups' },
                  { label: 'Maintenance, Jobs & Monitoring', slug: 'admin/operations/maintenance' },
                ],
              },
            ],
          },
          {
            label: 'Developer Manual',
            id: 'developer',
            link: '/developer/',
            icon: 'laptop',
            items: [
              { label: 'Overview', slug: 'developer' },
              {
                label: 'App Platform',
                items: [
                  { label: 'Architecture & Getting Started', slug: 'developer/apps/getting-started' },
                  { label: 'Manifest Reference (v1)', slug: 'developer/apps/manifest' },
                  { label: 'Runtime, Storage & Gateway', slug: 'developer/apps/runtime-and-security' },
                  { label: 'Permissions, OAuth & Tokens', slug: 'developer/apps/permissions-and-auth' },
                  { label: 'Frontend App Bridge SDK', slug: 'developer/apps/app-bridge' },
                  { label: 'Webhooks, Notifications & Presence', slug: 'developer/apps/webhooks-and-notifications' },
                  { label: 'Zero-Knowledge Push & LiveKit RTC', slug: 'developer/apps/push-and-rtc' },
                  { label: 'Publishing & Catalog CI', slug: 'developer/apps/publishing' },
                ],
              },
              {
                label: 'Server & APIs',
                items: [
                  { label: 'Backend REST API', slug: 'developer/backend/rest-api' },
                  { label: 'Multipart Uploads', slug: 'developer/backend/multipart-uploads' },
                  { label: 'SettingsService Architecture', slug: 'developer/backend/settings-service' },
                ],
              },
            ],
          },
          {
            label: 'App Store',
            link: 'https://apps.fynncloud.ch',
            icon: 'puzzle',
          },
        ]),
        starlightLinksValidator(),
      ],
    }),
    // Work around Astro 6 leaving `config.markdown.gfm` undefined so MDX enables remark-gfm tables.
    mdx({ optimize: true, gfm: true }),
  ],
});

---
title: Single Sign-On (OIDC, LDAP & Headers)
description: Configure OpenID Connect (Keycloak, Authentik, Entra ID), Active Directory / OpenLDAP, or Trusted Reverse-Proxy Headers with group sync.
---

FynnCloud supports three enterprise Single Sign-On (SSO) methods:

1. **OpenID Connect (OIDC)** — Works with Keycloak, Authentik, Microsoft Entra ID, Okta, Authelia, Zitadel, and Google Workspace.
2. **LDAP / Active Directory** — Direct directory authentication with TLS and periodic user/group sync.
3. **Trusted Reverse-Proxy Headers** — Forward-auth integration (Authelia, Authentik Proxy, Pomerium, Cloudflare Access) verified with a shared proxy secret.

:::note[Admin UI vs. Environment Variables]
All SSO settings—including secrets (`SSO_OIDC_CLIENT_SECRET`, `SSO_LDAP_BIND_PASSWORD`, and `SSO_HEADER_SECRET`)—can be configured live in **Administration → Settings → SSO**, where secrets are stored encrypted at rest and changes apply immediately across all server replicas without a restart.

If you prefer declarative configuration, set the environment variables (or `<KEY>_FILE` secret files) below. Any setting defined via environment variable takes precedence and becomes read-only in the Admin UI.
:::

---

## OpenID Connect (OIDC)

### Callback URL to Register in Your Identity Provider

Register this redirect URI in your OIDC client (Keycloak, Authentik, Entra ID, etc.):

```text
https://<your-fynncloud-domain>/api/auth/oidc/<providerKey>/callback
```

With the default provider key (`main`), the URL is:

```text
https://cloud.example.com/api/auth/oidc/main/callback
```

The base domain comes from your **`APP_FRONTEND_URL`** setting. Native macOS and iOS clients sign in through the browser against FynnCloud Server and then return to the app automatically, so your identity provider only needs the single callback URL above.

### Environment Variables

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SSO_OIDC_ENABLED` | `OIDC_ENABLED` | **Required** | `false` | Set `true` to show the OIDC sign-in button on the login screen. |
| `SSO_OIDC_ISSUER_URL` | `OIDC_ISSUER_URL` | **Required** | `""` | Base issuer URL serving `/.well-known/openid-configuration` (must use `https://` in production). |
| `SSO_OIDC_CLIENT_ID` | `OIDC_CLIENT_ID` | **Required** | `""` | OAuth client ID from your identity provider. |
| `SSO_OIDC_CLIENT_SECRET` | `OIDC_CLIENT_SECRET` | **Required*** | `""` | OAuth client secret *(secret)*. Required for confidential clients (recommended for Keycloak, Authentik, Entra ID); optional only for public PKCE-only clients. |
| `SSO_OIDC_PROVIDER_KEY` | `OIDC_PROVIDER_KEY` | Optional | `"main"` | URL-safe slug used in `/api/auth/oidc/<providerKey>/callback`. |
| `SSO_OIDC_DISPLAY_NAME` | `OIDC_DISPLAY_NAME` | Optional | `"Single Sign-On"` | Label displayed on the login button. |
| `SSO_OIDC_SCOPES` | `OIDC_SCOPES` | Optional | `"openid email profile"` | Space-separated OIDC scopes to request. |
| `SSO_OIDC_GROUPS_CLAIM` | `OIDC_GROUPS_CLAIM` | Optional | `"groups"` | ID token claim containing the user's group names. |

### Minimal OIDC Example

```dotenv
# Required
SSO_OIDC_ENABLED=true
SSO_OIDC_ISSUER_URL=https://auth.example.com/realms/company
SSO_OIDC_CLIENT_ID=fynncloud
SSO_OIDC_CLIENT_SECRET=your-oidc-client-secret

# Optional
SSO_OIDC_DISPLAY_NAME=Sign in with Company SSO
SSO_OIDC_GROUPS_CLAIM=groups
```

---

## LDAP / Active Directory

FynnCloud connects directly to your LDAP or Active Directory server over TLS 1.2+ with strict certificate verification, referrals disabled, and a 10-second request timeout.

### Environment Variables

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SSO_LDAP_ENABLED` | `LDAP_ENABLED` | **Required** | `false` | Set `true` to enable LDAP authentication. |
| `SSO_LDAP_HOST` | `LDAP_HOST` | **Required** | `"localhost"` | Directory server hostname (must match the server's TLS certificate). |
| `SSO_LDAP_BASE_DN` | `LDAP_BASE_DN` | **Required** | `""` | Base DN for user searches (e.g. `ou=users,dc=example,dc=com`). |
| `SSO_LDAP_BIND_DN` | `LDAP_BIND_DN` | Conditional | `""` | Service account DN used to look up users and groups. Required for Active Directory and any directory that disallows anonymous search. |
| `SSO_LDAP_BIND_PASSWORD` | `LDAP_BIND_PASSWORD`, `LDAP_PASSWORD` | Conditional | `""` | Service account password *(secret)*. **Required whenever `SSO_LDAP_BIND_DN` is set.** |
| `SSO_LDAP_USE_SSL` | `LDAP_USE_SSL` | Optional | `true` | Connect over LDAPS (`ldaps://`). Set `false` to use plain LDAP or StartTLS. |
| `SSO_LDAP_PORT` | `LDAP_PORT` | Optional | Auto (`636` / `389`) | Automatically uses `636` when SSL is enabled and `389` otherwise. |
| `LDAP_STARTTLS` *(boot-only)* | — | Optional | `false` | Boot-time environment variable (requires restart). Upgrades a port `389` connection with StartTLS when `SSO_LDAP_USE_SSL=false`. |
| `SSO_LDAP_USER_FILTER` | `LDAP_USER_FILTER` | Optional | `"(uid={username})"` | User lookup filter. For Active Directory, use `(sAMAccountName={username})`. |
| `SSO_LDAP_GROUP_BASE_DN` | `LDAP_GROUP_BASE_DN` | Optional | `""` | Separate base DN for group searches (falls back to `SSO_LDAP_BASE_DN`). |
| `SSO_LDAP_GROUP_FILTER` | `LDAP_GROUP_FILTER` | Optional | `""` | Custom group search filter using `{userDN}` and `{username}` (overrides reading `memberOf`). |
| `SSO_LDAP_TRUST_EMAIL` | `LDAP_TRUST_EMAIL` | Optional | `false` | Allow linking an existing non-admin local account when its email matches the LDAP `mail` attribute. |
| `SSO_LDAP_UUID_ATTRIBUTE` | `LDAP_UUID_ATTRIBUTE` | Optional | `"auto"` | Immutable unique ID attribute used to track users across renames (see below). |

### Minimal LDAP Example (Active Directory)

```dotenv
# Required
SSO_LDAP_ENABLED=true
SSO_LDAP_HOST=ad.example.com
SSO_LDAP_BASE_DN=ou=users,dc=example,dc=com
SSO_LDAP_BIND_DN=cn=fynncloud-svc,ou=service-accounts,dc=example,dc=com
SSO_LDAP_BIND_PASSWORD=your-service-account-password

# Optional (recommended for Active Directory)
SSO_LDAP_USER_FILTER=(sAMAccountName={username})
```

### Unique User ID Resolution

When `SSO_LDAP_UUID_ATTRIBUTE` is set to `"auto"` (the default), FynnCloud looks for a permanent directory ID in this order:

```text
objectguid → entryuuid → ipauniqueid → nsuniqueid → guid
```

If none of these attributes exist on the user's directory entry, sign-in is rejected rather than falling back to a mutable Distinguished Name. Only set `SSO_LDAP_UUID_ATTRIBUTE=dn` if your directory has no unique ID attribute and you accept using the DN as the user identifier.

### Automatic Directory Sync

When `SSO_USER_SYNC` or `SSO_GROUP_IMPORT` is enabled with LDAP, FynnCloud automatically synchronizes users and groups **every 15 minutes**. You can also trigger an immediate sync from **Administration → Settings → SSO**.

---

## Trusted Reverse-Proxy Headers

Trusted Header SSO lets an authenticating reverse proxy (such as **Authelia**, **Authentik ForwardAuth**, **Pomerium**, or **Cloudflare Access**) handle login and pass the signed-in user's identity to FynnCloud via HTTP headers.

### Environment Variables

All three **Required** settings must be configured or Trusted Header authentication will refuse every request (fail closed).

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `SSO_HEADER_ENABLED` | `TRUSTED_HEADER_ENABLED` | **Required** | `false` | Set `true` to enable Trusted Header authentication. |
| `SSO_HEADER_EMAIL` | `TRUSTED_EMAIL_HEADER` | **Required** | `""` | Name of the HTTP header carrying the user's email address (e.g. `Remote-Email`). |
| `SSO_HEADER_SECRET` | `TRUSTED_HEADER_SECRET`, `AUTH_TRUSTED_HEADER_SECRET` | **Required** | `""` | Shared secret *(secret)* that your proxy **must** send on every request in the **`X-Auth-Secret`** (or **`X-Proxy-Secret`**) HTTP header. Authentication fails closed if unset. |
| `SSO_HEADER_NAME` | `TRUSTED_NAME_HEADER` | Optional | `""` | Name of the HTTP header carrying the user's display name (e.g. `Remote-Name`). |
| `SSO_HEADER_GROUPS` | `TRUSTED_GROUPS_HEADER` | Optional | `""` | Name of the HTTP header carrying comma-separated group names (e.g. `Remote-Groups`). Combine with [Group Sync](#provisioning-account-linking--group-sync) below. |
| `SSO_HEADER_ROLE` | `TRUSTED_ROLE_HEADER` | Optional | `""` | Name of the HTTP header carrying the user's role (e.g. `Remote-Role`). Sending `admin` (case-insensitive) grants Administrators membership; any other value (or omitting the header) revokes role-granted admin access, while never demoting the last remaining admin. |
| `SERVER_TRUSTED_PROXIES` *(boot-only)* | `TRUSTED_PROXIES` | Recommended | `""` | Boot-time environment variable (requires restart). Comma-separated IPs/CIDRs of your reverse proxy so rate limiting and audit logs record real client IPs. |

### Minimal Trusted Header Example

**1. FynnCloud environment variables (or configure the `SSO_HEADER_*` fields in Admin Settings):**

```dotenv
# Required — all three must be set
SSO_HEADER_ENABLED=true
SSO_HEADER_EMAIL=Remote-Email
SSO_HEADER_SECRET=replace-with-a-long-random-secret

# Optional — map additional user profile, group, and role headers
SSO_HEADER_NAME=Remote-Name
SSO_HEADER_GROUPS=Remote-Groups
SSO_HEADER_ROLE=Remote-Role

# Recommended (boot-time) — trust forwarded client IPs from your proxy
SERVER_TRUSTED_PROXIES=127.0.0.1/32,172.16.0.0/12
```

**2. Reverse proxy headers sent to FynnCloud:**

Your authenticating proxy must strip any incoming identity or secret headers from external clients and inject its own verified headers, including **`X-Auth-Secret`** (matching `SSO_HEADER_SECRET`).

Example Nginx `location` snippet (assuming forward auth sets `$auth_email`, `$auth_name`, `$auth_groups`):

```nginx
# Strip any client-supplied values and inject verified headers
proxy_set_header X-Auth-Secret "replace-with-a-long-random-secret";
proxy_set_header Remote-Email  $auth_email;
proxy_set_header Remote-Name   $auth_name;
proxy_set_header Remote-Groups $auth_groups;
```

Example Caddy `reverse_proxy` snippet:

```text
reverse_proxy 127.0.0.1:11000 {
    header_up X-Auth-Secret "replace-with-a-long-random-secret"
    # Forward verified headers populated by your forward_auth directive
    header_up Remote-Email  {http.request.header.Remote-Email}
    header_up Remote-Name   {http.request.header.Remote-Name}
    header_up Remote-Groups {http.request.header.Remote-Groups}
}
```

:::caution[Security requirements for Trusted Headers]
- **Always use a strong random `SSO_HEADER_SECRET`** (e.g. `openssl rand -base64 32`) and send it in `X-Auth-Secret` (or `X-Proxy-Secret`). FynnCloud refuses trusted-header authentication if this secret is empty.
- **Strip untrusted client headers at the proxy** so external users cannot spoof `Remote-Email`, `Remote-Groups`, `Remote-Role`, or `X-Auth-Secret`.
- **Do not expose FynnCloud Server directly** on a public port that bypasses your authenticating proxy.
- FynnCloud automatically rejects requests containing duplicate values for any configured identity or secret header.
:::

---

## Provisioning, Account Linking & Group Sync

These optional settings apply across OIDC, LDAP, and Trusted Headers (except `SSO_USER_SYNC`, which applies to LDAP):

| Environment Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `SSO_AUTO_PROVISION` | Optional | `true` | Automatically create a FynnCloud account on a user's first SSO sign-in (up to your user limit). Set `false` to allow only pre-existing accounts. |
| `SSO_USER_SYNC` | Optional | `false` | Periodically synchronize the LDAP user catalog into FynnCloud (every 15 minutes). |
| `SSO_GROUP_IMPORT` | Optional | `false` | Automatically create local FynnCloud groups matching incoming IdP group names and keep memberships in sync. |
| `SSO_GROUP_AUTO_MATCH` | Optional | `false` | Automatically assign users to existing non-admin, non-system local groups whose name matches an incoming IdP group. |
| `SSO_GROUP_PREFIX` | Optional | `""` | Prefix prepended to imported group names (e.g. `LDAP: ` imports `engineering` as `LDAP: engineering`). Does not filter groups. |
| `SSO_GROUP_MAP` | Optional | `""` | Explicit mapping rules in `external->local` format, separated by `;` or newlines (e.g. `cn-admins->administrators;engineering->dev-team`). Required to grant administrator access via groups. |

### Built-In Safety Guarantees

- **Usernames and emails stay stable after renames:** On subsequent logins, FynnCloud updates only the user's **display name** from your identity provider. Usernames and email addresses are intentionally preserved so WebDAV URLs, shares, and audit history never break.
- **Local administrator accounts are never auto-linked by email:** Even if an identity provider returns a verified email matching an existing local administrator, FynnCloud refuses to auto-link them to prevent privilege escalation. Link admin accounts explicitly or assign admin privileges through `SSO_GROUP_MAP`.
- **Auto-matching never elevates to Administrators:** `SSO_GROUP_AUTO_MATCH` only matches standard local groups (including custom storage-tier groups), never built-in system or administrator groups. Use `SSO_GROUP_MAP` to explicitly grant admin access.
- **Manual group memberships are preserved:** FynnCloud tracks which SSO provider granted each group membership. Removing a user from an IdP group removes only that provider's membership on the next sign-in, leaving manually assigned local groups untouched.

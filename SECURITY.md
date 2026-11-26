# Security policy for the Plexichat client

Last updated: 2026-10-03

## Report a problem

If you find a security issue, report it in private:

- Email: `security@plexichat.com`

Do not open a public issue for a security finding. Include steps to reproduce, affected version, and logs if available.

## What this app is

The client is a static web app. You build it with Vite and serve it with Nginx. Your browser calls the Plexichat server over REST at `/api/v1` and over a WebSocket at `/gateway`.

Authentication uses `HttpOnly` cookies and server sessions. The client does not store primary tokens in `localStorage`.

### Trust zones

| Zone | What it covers |
|------|----------------|
| Public (no login) | Login, register, and forgot/reset password pages |
| Authenticated (cookie) | App, settings, and WebSocket at `/gateway` |
| OAuth | Redirect flow with a state cookie and PKCE |

## Authentication and OAuth

### PKCE

- To start an OAuth login, you send `code_challenge` with `code_challenge_method: S256` to `GET /auth/oauth/{provider}/login`. The server requires `S256` and rejects missing or malformed challenges.
  - See `plexichat/src/api/routes/auth/oauth.py:128`
- To complete the login, you send `code_verifier` to `POST /auth/oauth/{provider}/callback`. The server checks the verifier with `verify_pkce` against the stored challenge.
  - See `plexichat/src/api/schemas/auth.py:274` and `plexichat/src/api/routes/auth/oauth.py:419`
- The `code_challenge` must match `^[A-Za-z0-9\-._~]{43,128}$`. See `plexichat/src/api/routes/auth/oauth.py:85`.

### State and redirect URI

- The server sets a short-lived `HttpOnly` cookie named `plexichat_oauth_state` when you start the flow. The callback must send the same `state` value, and the cookie must match the `state` with `hmac.compare_digest`. This blocks login CSRF. See `plexichat/src/api/routes/auth/oauth.py:378`.
- `redirect_uri` must exactly match an entry in `oauth.<provider>.allowed_redirect_uris`. The server normalizes only trailing slashes and does not allow prefix or substring matches. See `plexichat/src/api/routes/auth/oauth.py:74`.

## Rate limits

Real defaults come from `plexichat/src/config_defaults.py:270`. Do not use the old values of 100, 120, or 60 from outdated docs.

| Scope | Limit | Window | Burst |
|-------|-------|--------|-------|
| Global | 25000 | 60 seconds | 5000 |
| User | 10000 | 60 seconds | 2500 |
| IP | 5000 | 60 seconds | 1500 |

Configure the same limits in Nginx and in the server config. If you change a limit, update all three places.

## Data shapes you must validate

- The channel type field is `channel_type` (values: `text`, `voice`, `category`). It is not `type`. The schema also includes `read_receipts_enabled`.
  - See `plexichat/src/api/schemas/servers.py:87` and `plexichat/src/api/schemas/servers.py:107`
- `MessageResponse.read_by` is a list of `ReaderInfo` objects with `id`, `username`, and `avatar_url`. It is not a list of strings. The response also includes `deleted`, `mentions`, `poll`, and `poll_results`.
  - See `plexichat/src/api/schemas/messages.py:84` and `plexichat/src/api/schemas/messages.py:129`
- `GET /users/{id}/presence` returns `404` when you do not have a relationship with the user (you are not the user, a friend, or a member of a shared server). It does not return `offline`.
  - See `plexichat/src/api/routes/presence.py:379`

## Gateway and health

- The WebSocket gateway is at `/gateway`. It is not `/ws/`.
  - See `plexichat/src/api/websocket/gateway.py:261`
- The readiness probe is at `GET /api/v1/ready`.
  - See `plexichat/src/api/routes/health.py:18`
- The detailed health check is at `GET /api/v1/health`.
- Gateway opcodes you must handle include `50 RATCHET_UPDATE` and `60-67` for `ARTIFACT` and `SUM`. See `plexichat/src/api/websocket/opcodes.py:40`.
- Gateway intents you must request include `20 ARTIFACTS` and `21 SUMS`. See `plexichat/src/core/events/types.py:120`.
- The Vite dev and preview servers proxy both `/api` and `/gateway` to `http://127.0.0.1:5411`. See `plexichat-client/vite.config.js` (`server.proxy` and `preview.proxy`).

## Routes that affect security review

Include these routes in your review:

- `POST /channels/{id}/messages/bulk-delete` and `GET /channels/{id}/messages/last-read`
- `GET /media/proxy?url={url}` — the server fetches the URL with SSRF validation and DNS rebinding protection. See `plexichat/src/api/routes/media.py:465`.
- `PATCH /webhooks/{id}` and `POST /webhooks/{id}/regenerate-token` — editing and rotating webhooks. See `plexichat/src/api/routes/webhooks.py:59`.
- `PUT /users/@me/settings/bulk` — updating many settings at once. See `plexichat/src/api/routes/settings.py:147`.
- `GET /api/v1/media/attachments/{filename}` — serving media with a signed URL. See `plexichat/src/api/media_serving.py` (`register_attachment_route`).
- Admin sub-routers for `reindex`, `migrations`, and `roles`. See `plexichat/src/api/routes/admin/__init__.py:13`.

## Admin RBAC

- The server rejects `*` and `users.*` when you create or update a role. The check returns `400`.
  - See `plexichat/src/api/routes/admin/roles.py:200`
- Valid scopes are defined in `plexichat/src/core/admin/permissions.py:42` (`PERMISSION_SCOPES`). Do not use these scopes:

| Invalid scope | What to use instead |
|---------------|---------------------|
| `users.force_password_change` | Not defined; use an existing scope such as `users.force_username_change` if you need a user-force action |
| `servers.ban` | Not defined; server actions use `servers.edit` and related scopes |
| `reports.resolve` | Use `reports.action` |

## Infrastructure versions

| Component | Version | Proof |
|-----------|---------|-------|
| Postgres | `18-alpine` | `docker-compose.yml` (`db` service) |
| Valkey | `9.1.1` | `docker-compose.yml` Valkey service |
| Python | `3.14` | `Dockerfile` |

Include these versions in your SBOM and deployment checks.

## Configuration keys

Use the correct server keys from `plexichat/src/config_defaults.py`:

| Use this | Do not use this | Proof |
|----------|-----------------|-------|
| `server.host`, `server.port`, `server.reload` | `api.host`, `api.port`, `api.workers` | `config_defaults.py:70` |
| `api_prefix` | `api.prefix` | `config_defaults.py:130` |
| Flat `cors` keys | Nested `cors.*` | Config defaults CORS section |
| `tls` | `api.ssl` | `config_defaults.py:618` |
| SFU `aiortc` (default) | `mediasoup` | `config_defaults.py:396` |

## Security controls in the app

### SSRF

- The server address must be in an allow-list. Private IPs are blocked.
- DNS TTL is 30 seconds to reduce TOCTOU risk.
- Hostnames are resolved to IPs before fetch.
- The `Host` header is set to the original hostname.

### CSRF

- Session cookies use `SameSite=Lax`.
- State-changing calls check `Origin` or `Referer` against an allow-list.
- The fallback check is `Sec-Fetch-Site` when `Origin` is missing.

### CSP

- `script-src` uses nonces or hashes. Do not add `unsafe-inline` or `unsafe-eval`.
- `style-src` uses nonces. The exception is `unsafe-inline` for `style-src-attr` only.
- `connect-src` is limited to the API origin and `/gateway`. In the nginx
  image it comes from `PLEXICHAT_CONNECT_SRC` (rendered into
  `/etc/nginx/conf.d/default.conf` at container start); the default is
  `'self'`, which only works when `serverUrl` is the page's own origin.
  A deployment pointing `serverUrl` at another host (e.g.
  `https://api.example.com`) must set
  `PLEXICHAT_CONNECT_SRC="'self' https://api.example.com wss://api.example.com"`
  or the browser blocks every API call with a connect-src violation.
- You can test with `csp_report_only`.

### Local workbook files

- A `.plexisum` file is untrusted input: it may arrive from a download or a
  shared drive. Its zstd body is decoded as a bounded stream and rejected once
  the payload would pass `MAX_DECOMPRESSED_SIZE` (64 MiB), so a small
  compressed bomb cannot expand without bound before the checksum check. See
  `src/js/suite/apps/plexisum/container.js`.
- A workbook's formula cells are evaluated locally; the formula engine bounds
  what a single formula can materialise (see the formula-engine README).

### Session

- Cookies are `HttpOnly`. JavaScript cannot read them.
- The `Secure` flag follows the request scheme (on when you use HTTPS).
- Tokens are checked for length and control characters before storage.
- Presence checks enforce friend or shared-server relationships. Strangers get `404`.

## Hardening checklist

- [ ] Turn on TLS in Nginx.
- [ ] Serve static files with `Cache-Control: public, immutable` for hashed assets.
- [ ] Set strong CSP headers in Nginx.
- [ ] Turn on HSTS.
- [ ] Set CORS only for your API domain.
- [ ] Check `DEFAULT_SERVER_ADDRESS` at build time.
- [ ] Review `nginx.conf.example` headers.
- [ ] Set `api_prefix` to `/api/v1` and the gateway to `/gateway`.

## Session and device security scope

The following are implemented on the server and are part of your security
scope; do not treat them as absent:

- Bookmarks, message forwarding, and scheduled messages — server routes in
  `plexichat/src/api/routes/features/`, client entry points in `src/js/features/`.
- Trusted devices — `GET /auth/devices`, `PATCH`/`DELETE /auth/devices/{device_id}`,
  and `POST /auth/devices/trust` / `/untrust` in
  `plexichat/src/api/routes/auth/devices.py`.
- Per-session duration controls — `sessions.trusted_expire_hours` and the
  related TTL keys in `plexichat/src/config_defaults_authentication.py:111`.

The client surfaces device listing, rename, and revoke alongside the
session-duration control under Settings → Sessions (`src/js/settings/sessions/`).
Trust/untrust is a server-side action and is not offered in that UI.

## Known limits

1. DNS rebinding can still occur inside the 30-second TTL. You need a server-side IP check on each outbound call for full safety.
2. The `/bundle/` regex strip for ES6 imports is best-effort.
3. OAuth error text may appear in redirect URLs and leak to browser history. Do not log redirect URLs.

## Changelog

| Date | Change |
|------|--------|
| 2026-10-03 | Decode `.plexisum` containers as a bounded stream under `MAX_DECOMPRESSED_SIZE`, so a decompression bomb is rejected instead of expanded |
| 2026-08-28 | Fix PKCE (`code_challenge` S256 required, `code_verifier` on callback), `redirect_uri` allow-list, presence `404`, gateway `/gateway`, health `/api/v1/ready`, opcodes `50` and `60-67`, intents `20` and `21`, RBAC wildcard rejection, infra versions, and config keys |
| 2025-01 | Reduce DNS cache TTL from 5 minutes to 30 seconds |
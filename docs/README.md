# Plexichat client docs

Plexichat web client is the static Vite app for Plexichat. You build it with Vite, serve it with Nginx, and configure it at runtime through `/config.js`.

Use this guide to build, run, and integrate the Plexichat web client.

## What is in this folder

| File | What it covers |
|------|----------------|
| `api_reference.md` | How the browser calls the REST API |
| `client-configuration.md` | Build and runtime config |
| `deployment.md` | How you deploy with Nginx and Releases |
| `README.md` | This guide |
| `a136-to-a217-gap-and-build-plan.md` | Older a136/a217 gap and build plan notes (not current version guidance) |

## Big picture

The client is a static Vite app. Nginx serves HTML, JS, and CSS. Your browser calls the server directly.

```text
Browser -> Nginx (static HTML/JS/CSS)
Browser -> REST at /api/v1 -> Plexichat server
Browser -> WebSocket at /gateway -> Plexichat gateway
```

- The API base is `/api/v1`. See `plexichat-client/src/js/api/core.js`.
- The WebSocket gateway is at `/gateway`. See `plexichat-client/vite.config.js` (`server.proxy` and `preview.proxy`) and `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`).
- The readiness probe is at `GET /api/v1/ready`. See `plexichat/src/api/routes/health.py:40`.

## Features

You can do the following with the current client:

- Send real-time messages and use threads in channels.
- Manage servers and channels.
- Add friends and send DMs.
- Use voice, video, and screen share through WebRTC.
- Choose themes and sync settings to the cloud.
- Cache API responses in `localStorage` (`plexichat_api_cache`), chat state/messages in IndexedDB, and Suite workspace data in IndexedDB for fast loads.

Bookmarks, message forwarding, and scheduled messages exist as `/features/*` endpoints (see `api_reference.md`). Trusted devices and per-session durations also exist: the server serves `GET /auth/devices` and `/auth/devices/trust` / `/untrust` (`plexichat/src/api/routes/auth/devices.py`) and configures `sessions.trusted_expire_hours` (`plexichat/src/config_defaults_authentication.py:114`); the client exposes them under Settings → Sessions (`src/js/settings/sessions/`).

## Build steps

You build with Vite. See `plexichat-client/vite.config.js` (`build`):

1. Run the build:

   ```bash
   npm run build
   ```

2. Vite compiles JS and CSS and splits code into chunks.
3. Vite writes hashed files to `dist/`.

### Entry files

All entry files are in `src/`:

- `index.html`, `app.html`, `suite.html`, `register.html`, `settings.html`, `forgot-password.html`, `reset-password.html`, `error.html`, `oauth-callback.html`

### Code splitting

- Editor dependencies (`@codemirror/*`, `@lezer/*`) go to `editor-*` chunks.
- Univer (`@univerjs/*` `0.25.1`) goes to the `univer` chunk. The browser loads this chunk only for PlexiSum sheets.
- `servers.js`, `voice.js`, and `messages.js` get their own chunks.

## Run in development

1. Start hot reload:

   ```bash
   npm run dev
   ```

2. Open `http://localhost:5173` in your browser.

The dev server proxies `/api`, `/health`, and `/gateway` to `http://127.0.0.1:5411`. See `plexichat-client/vite.config.js` (`server.proxy`).

## Run in production

1. Build the app:

   ```bash
   npm run build
   ```

2. Serve `dist/` with Nginx. See `plexichat-client/README.md` for the Nginx config.

3. Preview locally without Nginx:

   ```bash
   npm run preview
   ```

4. Open `http://localhost:4173` in your browser.

## Key API facts you need

| Topic | Correct behavior |
|-------|------------------|
| OAuth login | You send `code_challenge` with `S256` to `GET /auth/oauth/{provider}/login`. You send `code_verifier` to `POST /auth/oauth/{provider}/callback`. The `redirect_uri` must exactly match the allow-list. See `plexichat/src/api/routes/auth/oauth.py:842` and `plexichat/src/api/schemas/auth.py:315`. |
| Presence | `GET /users/{id}/presence` returns `404` when you are not a friend and do not share a server with the target. See `plexichat/src/api/routes/presence.py:644`. |
| Rate limits | Global `25000/60s` burst `5000`, user `10000/60s` burst `2500`, IP `5000/60s`. See `plexichat/src/config_defaults.py:299`. |
| Channel schema | Field is `channel_type` (values: `text`, `voice`, `category`), plus `read_receipts_enabled`. See `plexichat/src/api/schemas/servers.py:149`. |
| Message schema | `read_by` is a list of `ReaderInfo` objects with `id`, `username`, `avatar_url`. The response also includes `deleted`, `mentions`, `poll`, and `poll_results`. See `plexichat/src/api/schemas/messages.py:198`. |
| Extra routes | `POST /channels/{id}/messages/bulk-delete`, `GET /channels/{id}/messages/last-read`, `GET /media/proxy`, webhook `PATCH /webhooks/{id}` and `POST /webhooks/{id}/regenerate-token`, `PUT /users/@me/settings/bulk`, media `GET /api/v1/media/attachments/{filename}`. |
| Admin RBAC | `*` and `users.*` are invalid when you create a role. See `plexichat/src/core/admin/permissions.py:184`. Valid scopes are in `plexichat/src/core/admin/permissions.py:58` (for example, use `reports.action`, not `reports.resolve`). |
| Gateway | Path is `/gateway`. Opcodes include `50 RATCHET_UPDATE` and `60-67` for `ARTIFACT`/`SUM`. Intents include `20 ARTIFACTS` and `21 SUMS`. See `plexichat/src/api/websocket/opcodes.py:42` and `plexichat/src/core/events/types.py:120`. |
| Health | Readiness is `GET /api/v1/ready`. See `plexichat/src/api/routes/health.py:40`. |
| Infra | Postgres `18-alpine`, Valkey `9.1.1`, Python `3.14`. See `plexichat/docker/docker-compose.yml` (`db` service). |
| Server config | Use `server.host`/`server.port`/`server.reload`, `api_prefix`, flat `cors`, `tls`, and SFU `aiortc`. Do not use `api.host`/`api.port`/`api.workers`, `api.prefix`, `api.ssl`, or `mediasoup`. |

## File map

```text
plexichat-client/
  vite.config.js       # Build and proxy config
  package.json:3       # Version 1.0.0a154
  src/js/api/**        # REST clients (core.js, facade.js, messages.js, and more)
  src/js/websocket.js  # Gateway client
  src/js/state.js      # App state and cache
  public/              # Static assets
  nginx.conf.example   # Sample Nginx config
```

## Where to go next

- For API base and auth flow, read `src/js/api/core.js` and `src/js/api/auth.js`.
- For gateway opcodes, read `plexichat/src/api/websocket/opcodes.py:42`.
- For server config keys, read `plexichat/src/config_defaults.py`.
- For system docs, read `../../plexichat/docs/index.md` and `../../plexichat/docs/features.md`.
- For styles, read `../src/css/`.
- For HTML pages, read `../src/`.
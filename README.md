# Plexichat web client

Plexichat web client is a static Vite app that talks to the Plexichat server. You build it with Vite and you serve it with Nginx. Your browser calls the REST API and opens a WebSocket for live updates.

## Architecture

- Nginx serves static HTML, JS, and CSS.
- Your browser calls the REST API at `/api/v1`.
- Your browser opens a WebSocket at `/gateway` for live events.
- The API response cache persists snapshots in `localStorage` (`plexichat_api_cache`); chat state and messages cache in IndexedDB (`src/js/state.js`), and the Suite also stores workspace data in IndexedDB.

```text
Browser -> Nginx (static files) -> Plexichat API at /api/v1
Browser -> WebSocket at /gateway -> Plexichat gateway
```

- The API base is `/api/v1`. See `plexichat-client/src/js/api/core.js`.
- The gateway path is `/gateway`. See `plexichat-client/vite.config.js` (`server.proxy` and `preview.proxy`) and `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`).
- The readiness probe is `GET /api/v1/ready`. See `plexichat/src/api/routes/health.py:40`.

## Features

You can do the following in the current client:

- Register, log in, and set up 2FA with a QR code.
- Log in with OAuth using PKCE: you send `code_challenge` with `S256` to start the login, and you send `code_verifier` on the callback. See `plexichat/src/api/routes/auth/oauth.py:842` and `plexichat/src/api/schemas/auth.py:315`. The `redirect_uri` must exactly match the allow-list.
- Send messages and use threads in channels. Messages include `deleted`, `mentions`, and `poll`/`poll_results` when present.
- Mention users, roles, `@everyone`, and `@here`. You see highlights and alerts.
- Receive live updates for messages and presence through the gateway.
- Manage friends and view user profiles.
- Upload files and avatars. The server serves files at `/api/v1/media/attachments/{filename}` with a signed URL. See `plexichat/src/api/media_serving.py` (`register_attachment_route`).
- Change themes: dark, light, midnight, abyss, forest, ocean, sunset, nord.
- Sync settings to the cloud (theme, accent, font size, compact mode).
- Use the app on mobile with a responsive menu.
- Join voice channels (mute, deafen, speaking indicator) and use video and screen share.
- Search messages and manage pinned messages.
- Receive browser and in-app notifications with sounds.
- Edit personal notes for friends.
- Manage servers with roles, invites, bans, and an audit log.
- Send feedback.
- Set privacy for DMs and activity status.
- View tooltips and use compact message mode.
- Add emoji reactions.
- Use Markdown (bold, italic, code).

Bookmarks, scheduled messages, and message forwarding are implemented in `src/js/features/` (`bookmarks.js`, `scheduled.js`, `forward.js`) with API clients in `src/js/api/`, and the server serves `POST`/`GET`/`DELETE /api/v1/features/bookmarks`, `/api/v1/features/scheduled-messages`, and `POST /api/v1/features/forward`. They are reachable from the message context menu (bookmarks and forwarding), the user panel (bookmarks and scheduled messages), and `Ctrl+Shift+B` (bookmarks) / `Ctrl+Shift+S` (scheduled messages).

Trusted devices and per-session duration controls are implemented too, on both
sides. The server exposes `GET /api/v1/auth/devices`,
`PATCH`/`DELETE /api/v1/auth/devices/{device_id}`, and
`POST /api/v1/auth/devices/trust` / `/untrust` (see
`plexichat/src/api/routes/auth/devices.py`), and it reads
`sessions.trusted_expire_hours` from
`plexichat/src/config_defaults_authentication.py:114`. The client exposes
device management and the session-duration control under Settings → Sessions
(`src/js/settings/sessions/`).

## Requirements

- Node.js 22 (the Docker builder uses `node:22-alpine`; `package.json` declares no `engines` field)
- Python `3.14` on the server
- Postgres `18-alpine` and Valkey `9.1.1` on the server. See `plexichat/docker/docker-compose.yml` (`db` service).

## Install

1. Clone the repository:

   ```bash
   git clone https://gitlab.plexichat.com/plexichat/plexichat-client.git
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

The app version is `1.0.0a151`. See `plexichat-client/package.json:3`.

## Develop

1. Start the dev server:

   ```bash
   npm run dev
   ```

2. Open `http://localhost:5173` in your browser.

The dev server proxies `/api`, `/health`, and `/gateway` to `http://127.0.0.1:5411`. See `plexichat-client/vite.config.js` (`server.proxy`).

## Build

1. Build for production:

   ```bash
   npm run build
   ```

   Vite writes optimized files to `dist/`. You get:

   - Minified JS and CSS
   - Hashed file names for cache busting
   - Source maps for debugging

2. Preview the production build locally:

   ```bash
   npm run preview
   ```

3. Open `http://localhost:4173` in your browser.

Build configuration lives in `plexichat-client/vite.config.js` (`build`):

- Entry files: `index`, `app`, `suite`, `register`, `settings`, `forgot-password`, `reset-password`, `error`, `oauth-callback`
- Output dir: `dist/`
- Code splitting keeps the editor and Univer chunks separate from the main chat shell

### Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Build the production bundle to `dist/` |
| `npm run preview` | Serve the production preview |
| `npm run test` | Run Playwright tests on Chromium |
| `npm run test:mobile` | Run mobile tests |
| `npm run test:ui` | Open the Playwright UI |
| `npm run test:headed` | Run tests with a browser window |
| `npm run test:debug` | Debug tests |
| `npm run test:unit` | Run unit tests (Node's built-in runner, via the memory-capped wrapper) |

## Configure the client

The client is static. You set runtime config in `/config.js` at the Nginx root:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com',
  hideServerField: true,
  defaultTheme: 'ocean'
};
```

To mount the config in Docker, use:

```text
plexichat/docker/runtime/client-config.js:/usr/share/nginx/html/config.js:ro
```

## Configure Nginx

### Proxy the API and gateway (single-domain setup)

```nginx
location /api/ {
    proxy_pass https://api.plexichat.com;
}
location /gateway {
    proxy_pass https://api.plexichat.com;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

### Serve static files (production)

```nginx
server {
    listen 80;
    server_name chat.example.com;
    root /path/to/plexichat-client/dist;
    location / { try_files $uri /index.html; }
    location ~\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

## API details you need to know

| Topic | Correct value |
|-------|---------------|
| Channel create field | `channel_type` (values: `text`, `voice`, `category`), plus `read_receipts_enabled`. See `plexichat/src/api/schemas/servers.py:149`. |
| Message `read_by` | List of `ReaderInfo` objects with `id`, `username`, `avatar_url`. See `plexichat/src/api/schemas/messages.py:198`. |
| Presence `GET /users/{id}/presence` | Returns `404` when you are not a friend and do not share a server with the target. See `plexichat/src/api/routes/presence.py:644`. |
| Rate limits | Global `25000/60s` burst `5000`, user `10000/60s` burst `2500`. See `plexichat/src/config_defaults.py:299`. |
| Extra routes | `POST /channels/{id}/messages/bulk-delete`, `GET /channels/{id}/messages/last-read`, `GET /media/proxy`, webhook `PATCH /webhooks/{id}` and `POST /webhooks/{id}/regenerate-token`, `PUT /users/@me/settings/bulk`, media `GET /api/v1/media/attachments/{filename}` |

## Gateway opcodes and intents

- Opcodes include `50 RATCHET_UPDATE`, `60 ARTIFACT_SUBSCRIBE`, `61 ARTIFACT_UNSUBSCRIBE`, `62 ARTIFACT_OP`, `63 ARTIFACT_SYNC`, `64 SUM_SUBSCRIBE`, `65 SUM_UNSUBSCRIBE`, `66 SUM_OP`, `67 SUM_SYNC`, `68 ARTIFACT_OP_REJECTED`. See `plexichat/src/api/websocket/opcodes.py:42`.
- Intents include `20 ARTIFACTS` and `21 SUMS`. See `plexichat/src/core/events/types.py:120`.

## Server config keys

If you edit the server config, use these keys. The old keys no longer exist:

| Use this | Not this |
|----------|----------|
| `server.host`, `server.port`, `server.reload` | `api.host`, `api.port`, `api.workers` |
| `api_prefix` | `api.prefix` |
| Flat `cors` keys | Nested `cors.*` |
| `tls` | `api.ssl` |
| SFU `aiortc` (default) | `mediasoup` |

Proof: `plexichat/src/config_defaults.py:82`, `plexichat/src/config_defaults.py:142`, `plexichat/src/config_defaults.py:429`, `plexichat/src/config_defaults.py:661`.

## Project layout

```text
plexichat-client/
  vite.config.js
  package.json
  playwright.config.js
  dist/
  src/
    index.html
    app.html
    suite.html
    register.html
    settings.html
    forgot-password.html
    reset-password.html
    error.html
    oauth-callback.html
    css/
    js/
      api/            # REST clients, see src/js/api/**
      websocket.js
      state.js
      app.js
      servers.js
      messages.js
      friends/
      members.js
      channels.js
      ui.js
      settings/
      notifications.js
      mobile.js
      voice.js
  public/
  tests/
  nginx.conf.example
```

## Releases

A release is a tag, not a merge. Tag a commit on `dev` with the shared version
scheme (`1.0.0a151`, `1.0.0b1`, …) and push the tag:

```bash
git checkout dev && git pull
git tag -a 1.0.0a151 -m "1.0.0a151"
git push origin 1.0.0a151
```

That tag pipeline merges `dev` into `master` (`create_merge_request` requires the
release tag and ignores a green `dev` pipeline without one), builds Vite, pushes
the nginx bundle, and publishes `dist.zip` to GitLab Releases. `master` then cuts
a build marker `<version>-build<pipeline id>` from `validate_master_and_tag`,
with the prefix read from `package.json` (`1.0.0a147-build<pipeline id>` today); that
marker starts no pipeline and does not match the release pattern.

To install a published build:

1. Download `dist.zip`.
2. Unzip it to your Nginx root:

   ```bash
   unzip dist.zip -d /path/to/nginx/root
   sudo systemctl restart nginx
   ```

## UI design system

The client ships one visual language. Tokens live in `src/css/base/variables.css`;
see `src/css/README.md` for the full guide.

- **Squircle geometry.** Cards, fields, buttons, pills, and menus use the
  `--sq*` radius presets with `corner-shape: var(--corner-smoothing)`, which
  upgrades to true squircles where the browser supports
  `corner-shape: squircle`. Server icons and message avatars are squircles;
  server icons morph to a circle on hover.
- **Flat messages.** Chat messages are borderless rows on the surface. A burst
  of messages from one author collapses into a tight group (author header once
  per group, hover timestamps in the left gutter); hover raises a subtle
  `--surface-hover` tint, never a box.
- **Motion.** `--ease-out` for entrances, `--ease-spring` (overshooting) for
  playful pops such as hover actions and toggles, `--ease-swift` for exits.
  `prefers-reduced-motion` collapses all of it.
- **Surfaces.** Interactive rows use `--surface-hover` / `--surface-selected`
  tints; floating surfaces use layered `--shadow-menu` / `--shadow-pop`
  elevation. Color themes are OKLCH blocks (`data-theme` on `<html>`); the
  runtime accent (localStorage `plexichat-accent`) is pinned as an inline style
  and wins over theme blocks.

## Test

1. Install browsers:

   ```bash
   npx playwright install
   ```

2. Run tests:

   ```bash
   npm test
   npm run test:mobile
   ```

3. Run unit tests (Node's built-in runner, includes the renderer behavioral
   suite). Use the npm script, which routes every `node --test` process through
   the memory-capped wrapper — a bare `node --test` bypasses the cap:

   ```bash
   npm run test:unit
   ```

The e2e UI-system spec (`tests/e2e/ui-system.spec.cjs`) asserts the design
system behaviorally in Chromium: computed styles for flat message rows and the
squircle composer, hover/focus affordances, theme token flips, and
reduced-motion handling.

To use a custom server, set:

```bash
export TEST_BASE_URL=http://localhost:3000
npm test
```
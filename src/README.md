# Source files

You find all client sources in `src/`. You process them with Vite and you serve the output from `dist/`.

## Directory structure

```
src/
+-- index.html             # Login page (Vite entry)
+-- app.html               # Main app (Vite entry)
+-- suite.html             # PlexiSuite shell (Vite entry)
+-- register.html          # Register page (Vite entry)
+-- settings.html          # Settings page (Vite entry)
+-- forgot-password.html   # Request reset (Vite entry)
+-- reset-password.html    # Confirm reset (Vite entry)
+-- error.html             # Error page (Vite entry)
+-- oauth-callback.html    # OAuth redirect handler
+-- favicon.svg            # Source favicon (copied to public/)
+-- robots.txt             # Source robots.txt (copied to public/)
+-- css/
|   +-- themes/            # Color themes
|   +-- utilities/         # Utility classes
|   +-- entry-main.css     # Main CSS entry
+-- js/
    +-- api.js             # Barrel to ./api/index.js
    +-- api/               # Domain modules (see API client)
    +-- entry-login.js     # Login entry
    +-- entry-main.js      # App entry
    +-- entry-oauth-callback.js # OAuth PKCE callback entry
    +-- entry-register.js  # Register entry
    +-- entry-settings.js  # Settings entry
    +-- websocket.js       # Gateway manager (opcodes 0-68)
    +-- websocket-dispatch.js # DISPATCH router
    +-- app.js             # App logic
    +-- channels.js        # Channel UI
    +-- servers.js         # Server UI
    +-- messages.js        # Message formatting
    +-- voice.js           # WebRTC via aiortc
    +-- whiteboard.js      # Whiteboard fabric
    +-- ...                # Other feature modules
```

## Vite build

You define entries in `vite.config.js` (`build.rollupOptions.input`):

| Entry key | File |
| --- | --- |
| `index` | `src/index.html` |
| `app` | `src/app.html` |
| `suite` | `src/suite.html` |
| `register` | `src/register.html` |
| `settings` | `src/settings.html` |
| `forgot-password` | `src/forgot-password.html` |
| `reset-password` | `src/reset-password.html` |
| `error` | `src/error.html` |
| `oauth-callback` | `src/oauth-callback.html` |

You run `npm run build` to emit `dist/`. You hash all assets with `vite.config.js` (`hashFile`) and you append `?v=<hash>` to local HTML refs. You keep entry HTML as `no-store` in Nginx.

### Proxy for development

You proxy in `vite.config.js` (`server.proxy`, dev) and `vite.config.js` (`preview.proxy`, preview):

| Path | Target |
| --- | --- |
| `/api` | `http://127.0.0.1:5411` |
| `/health` | `http://127.0.0.1:5411` |
| `/gateway` | `http://127.0.0.1:5411` with `ws: true` |

You use `/gateway`, not `/ws`. You can override the target with `PLAYWRIGHT_BACKEND_URL`.

### Route middleware

You map `/app`, `/settings`, and `/suite` to their HTML files. You inject the initial route with `vite.config.js` (`injectInitialRoute`). You serve protected routes from `src/` in dev and from `dist/` in preview.

### Code splitting

You split chunks in `vite.config.js` (`build.rollupOptions.output.manualChunks`):

| Chunk | Source |
| --- | --- |
| `editor-*` | `@codemirror/*`, `@lezer/*` |
| `univer` | `@univerjs/*` |
| `chat-servers` | `src/js/servers.js` |
| `chat-voice` | `src/js/voice.js` |
| `chat-messages` | `src/js/messages.js` and `modules/messages/` |
| `artifact-adapters` | `plexiscript.js`, `plexiscribe.js`, `whiteboard.js` |

## API client

You import `PlexiAPI` from `src/js/api/index.js:13`. You assemble domain modules in `src/js/api/index.js:68`.

Key modules:

| Module | File | Purpose |
| --- | --- | --- |
| `core` | `api/core.js` | Init, request, cache, rate limits |
| `auth` | `api/auth.js` | Register, login, 2FA, logout |
| `channels` | `api/channels.js` | Channel read |
| `channel-mgmt` | `api/channel-mgmt.js` | Create, pins, typing, ack |
| `messages` | `api/messages.js` | Send, edit, delete, bulk-delete, last-read |
| `media` | `api/media.js` | Upload, chunked upload, `GET /media/proxy` |
| `webhooks` | `api/webhooks.js` | Create, `PATCH`, `regenerate-token` |
| `settings` | `api/settings.js` | `PUT /users/@me/settings/bulk` |
| `servers` | `api/servers.js` | Servers, members, roles |
| `health` | `api/health.js` | `/health`, `/version`, `/status`, `/capabilities` |

### Important routes

- You use `channel_type`, not `type`. See `plexichat/src/api/schemas/servers.py` (`ChannelCreateRequest`). The model includes `read_receipts_enabled`.
- You read `read_by` as `ReaderInfo` objects `{id, username, avatar_url}`, not strings. See `plexichat/src/api/schemas/messages.py` (`MessageResponse`).
- You bulk delete with `POST /channels/{id}/messages/bulk-delete`.
- You get the last read position with `GET /channels/{id}/messages/last-read`.
- You proxy media with `GET /media/proxy`. See `plexichat/src/api/routes/media.py:465`.
- You update webhooks with `PATCH /webhooks/{id}` and you regenerate the token with `POST /webhooks/{id}/regenerate-token`. See `plexichat/src/api/routes/webhooks.py:59`.
- You set settings in bulk with `PUT /users/@me/settings/bulk`. See `plexichat/src/api/routes/settings.py:147`.
- You access admin sub-routers under `/admin`. See `plexichat/src/api/routes/__init__.py:36`.

### Authentication details

- You send `code_challenge` with `S256` on OAuth login. See `plexichat/src/api/routes/auth/oauth.py` (`oauth_login_init`).
- You send `code_verifier` only on the callback. See `plexichat/src/api/schemas/auth.py` (`OAuthCallbackRequest`).
- You send `redirect_uri` that matches the allow-list exactly.
- A `404` from the presence endpoint does not mean the user is offline. The server returns `404` when you are not a friend or do not share a server. See `plexichat/src/api/routes/presence.py:379`.
- The server rejects the wildcard `*` in RBAC. See `plexichat/src/api/routes/admin/roles.py:200`.
- You check permission scopes in `plexichat/src/core/admin/permissions.py:42`.

### Rate limits

You handle these limits. See `plexichat/src/config_defaults.py:270`:

- Global: `25000` per `60` seconds, burst `5000`.
- Per user: `10000` per `60` seconds, burst `2500`, `300000` per hour, `5000000` per day.
- Per IP: `5000` per `60` seconds, burst `1500`.

## Gateway

You connect to `/gateway`. See `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`). You use opcodes `0`–`68` as defined in `src/js/websocket.js:14`. You include opcodes `50` and `60`–`68` for the ratchet and fabric. You set intents `1<<20` (`ARTIFACTS`) and `1<<21` (`SUMS`) plus `1<<1` (`GUILD_MEMBERS`) and `1<<8` (`GUILD_PRESENCES`).

## HTML entry points

Each `.html` file is a full HTML5 document. You do not use Jinja2 templating.

Each page includes:

- `<script src="/js/theme-init.js"></script>` — first in `<head>`, ahead of the
  stylesheet, so the saved theme is applied before first paint. A classic script
  (no `type="module"`), because module semantics imply `defer`. It lives in
  `public/js/` since Vite does not emit non-module script tags from HTML entries.
- `<script>window.PLEXICHAT_DEFAULT_SERVER = '';</script>` — top of `<body>`
- `<link rel="stylesheet" href="/css/entry-main.css">` — main CSS
- Page-specific `<script type="module" src="/js/entry-*.js">` — bottom of `<body>`

## Theme initialization

You run `theme-init.js` before render. You perform these steps:

1. Read `plexichat-theme` and `plexichat-accent` from `localStorage`.
2. Set `data-theme` and `data-layout-mode` on `<html>`.
3. Apply CSS custom properties (`--accent`, `--accent-rgb`) to the root.
4. Apply the layout class to `<body>`.

You prevent a flash of the wrong theme by running this script first.

## Public directory

You copy `public/favicon.svg` and `public/robots.txt` to `dist/`. You serve them at `/favicon.svg` and `/robots.txt`. You also keep originals in `src/` for Vite.

## Theming

You store the theme locally for fast load and you sync it to the cloud with the Settings API. You support these `data-theme` values: `dark`, `light`, `midnight`, `abyss`, `forest`, `ocean`, `sunset`, `nord`. You support the `theme-next` layout class (the sole layout mode). For details, see `css/README.md`.

## Artifacts and whiteboard

You render artifacts in the right drawer. You list voice, whiteboard, uploads, and files. You filter by type and you search by name. You sort by newest, oldest, duration, or type. You inline-render artifact messages.

### Whiteboard

You open boards with `window.openWhiteboard(artifact)`. You create boards with `window.createWhiteboard(scope)`. You broadcast strokes with `ARTIFACT_OP` opcode `62` and you sync snapshots with `ARTIFACT_SYNC` opcode `63`.

### Code editor

You open the editor with `window.openArtifactEditor(artifact)`. You autosave debounced edits with `ARTIFACT_OP` and you persist them with `updateArtifact`. You enforce the `artifact.edit` permission.

## Package

You set `name` to `plexichat-client` and `version` to `1.0.0a158`. You can read them in `package.json:2-3`. You use `vite ^6.0.0` for builds. You use `aiortc` on the backend (`plexichat/src/config_defaults.py:396`), not `mediasoup`.

## Feature endpoints

The client uses these `/features/*` endpoints; they exist on the server:

- Bookmarks (`POST`/`GET /features/bookmarks`, `DELETE /features/bookmarks/{message_id}`)
- Message forwarding (`POST /features/forward`)
- Scheduled messages (`POST`/`GET /features/scheduled-messages`, `DELETE /features/scheduled-messages/{scheduled_id}`)

You reach bookmarks and scheduled messages from the message context menu and from `Ctrl+Shift+B` and `Ctrl+Shift+S`.

## Session and device endpoints

These exist on the server and in the client; do not treat them as absent:

- Trusted devices — `GET /auth/devices`, `PATCH`/`DELETE /auth/devices/{device_id}`, and `POST /auth/devices/trust` / `/untrust` (see `plexichat/src/api/routes/auth/devices.py`). The client lists, renames, and forgets devices under Settings → Sessions (`src/js/settings/sessions/`).
- Per-session duration controls — the server reads `sessions.trusted_expire_hours` from `plexichat/src/config_defaults_authentication.py:111`, and the client exposes the control under Settings → Sessions (`src/js/settings/sessions/`).

Trust/untrust is a server-side action and is not offered in that UI.

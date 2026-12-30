# Plexichat web client

Plexichat web client is a static Vite app that talks to the Plexichat server.
You build it with Vite and you serve it with Nginx. Your browser calls the
REST API and opens a WebSocket for live updates.

The client is the main way people use a Plexichat server. You can chat in
servers, channels, and direct messages, join voice and video calls, and use
the PlexiSuite apps. You can host it on the same domain as the API or on a
separate domain.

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
- Log in with OAuth using PKCE. The `redirect_uri` must exactly match the server allow-list.
- Send messages and use threads in channels. Messages include `deleted`, `mentions`, and `poll`/`poll_results` when present.
- Mention users, roles, `@everyone`, and `@here`. You see highlights and alerts.
- Receive live updates for messages and presence through the gateway.
- Manage friends and view user profiles.
- Upload files and avatars. The server serves files at `/api/v1/media/attachments/{filename}` with a signed URL.
- Join voice channels (mute, deafen, speaking indicator) and use video and screen share.
- Search messages and manage pinned messages.
- Manage servers with roles, invites, bans, and an audit log.
- Use bookmarks, scheduled messages, and message forwarding from the message menu and keyboard shortcuts.
- Manage trusted devices and session duration under Settings → Sessions.
- Choose themes: dark, light, midnight, abyss, forest, ocean, sunset, nord. Settings sync to the cloud.
- Use the app on mobile with a responsive menu.
- Receive browser and in-app notifications with sounds.
- Add emoji reactions, use Markdown, edit friend notes, and send feedback.
- Copy a message or channel link from the context menu. Open a message link to jump to that message.
- Use the PlexiSuite apps: PlexiSum, PlexiStash, PlexiScribe, PlexiScript, and PlexiBoard.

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

The app version is `1.0.0a158`. See `plexichat-client/package.json:3`.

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
| `npm run lint` | Run ESLint, Stylelint, and HTMLHint |

## Configure the client

The client is static. You set runtime config in `/config.js` at the Nginx
root:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com',
  hideServerField: true,
  defaultTheme: 'ocean'
};
```

You can also mount the config in Docker:

```text
plexichat/docker/runtime/client-config.js:/usr/share/nginx/html/config.js:ro
```

See [docs/client-configuration.md](docs/client-configuration.md) for every
runtime option, build-time settings, and the server config keys the client
expects.

## Deploy

Serve `dist/` with Nginx and proxy `/api/` and `/gateway` to the Plexichat
server. Use `nginx.conf.example` as a starting point. Keep entry HTML
`no-store` and cache hashed assets for one year.

See [docs/deployment.md](docs/deployment.md) for the full Nginx setup, TLS
notes, and release artifact steps. For server deployment, see the server
repository's `docs/deployment/` directory.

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
   the memory-capped wrapper; a bare `node --test` bypasses the cap:

   ```bash
   npm run test:unit
   ```

The e2e UI-system spec (`tests/e2e/ui-system.spec.cjs`) checks design system
behavior in Chromium.

To use a custom server, set:

```bash
export TEST_BASE_URL=http://localhost:3000
npm test
```

## Releases

A release is a tag, not a merge. Tag a commit on `dev` with the shared version
scheme (`1.0.0a158`, `1.0.0b1`, …) and push the tag:

```bash
git checkout dev && git pull
git tag -a 1.0.0a158 -m "1.0.0a158"
git push origin 1.0.0a158
```

The tag pipeline merges `dev` into `master`, builds Vite, publishes the nginx
bundle, and publishes `dist.zip` to GitLab Releases.

To install a published build, download `dist.zip`, unzip it to your Nginx
root, and reload Nginx. See [docs/deployment.md](docs/deployment.md).

## Project layout

```text
plexichat-client/
  vite.config.js
  package.json
  playwright.config.js
  dist/
  docs/             # Configuration and deployment guides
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
      api/            # REST clients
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

## UI design system

The client ships one visual language. Tokens live in `src/css/base/variables.css`;
see `src/css/README.md` for the full guide. Main points:

- **Squircle geometry:** cards, fields, buttons, pills, and menus use the
  `--sq*` radius presets with `corner-shape: var(--corner-smoothing)`.
- **Flat messages:** chat messages are borderless rows with grouped authors.
- **Motion:** `--ease-out`, `--ease-spring`, and `--ease-swift`; `prefers-reduced-motion` collapses motion.
- **Surfaces:** floating surfaces use layered shadows; color themes are OKLCH blocks.

## Licensing

Plexichat requires a license for commercial use. Without one, premium features
are disabled. Contact `sales@plexichat.com` or visit `https://plexichat.com`.

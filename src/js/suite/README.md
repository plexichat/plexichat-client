# PlexiSuite client suite

This directory contains the client-side product boundary for the PlexiSuite expansion. Plexichat remains the core platform and default communication app. PlexiSuite adds standalone product surfaces that reuse Plexichat identity, permissions, artifacts, media, REST, and WebSocket systems.

## Before you begin

Make sure your environment matches the server infrastructure:

*   Python `3.14` for the server runtime. See `plexichat/Dockerfile`.
*   Postgres `18-alpine` and Valkey `9.1.1`. See `plexichat/docker-compose.yml` (`db` service).

You need a running Plexichat server. The client reuses the existing API transport in `../api/` and must not bypass its authentication or error conventions.

## Architecture

PlexiSuite surfaces run inside the authenticated client shell and talk to the Plexichat backend:

*   Server binding uses `server.host`, `server.port`, and `server.reload` in `plexichat/src/config_defaults.py:70`. The default host is `127.0.0.1` on port `8000`.
*   All REST endpoints are under `api_prefix` at `/api/v1` in `plexichat/src/config_defaults.py:130`.
*   TLS is configured under the `tls` key in `plexichat/src/config_defaults.py:618`. It is disabled by default.
*   The voice SFU default is `aiortc` in `plexichat/src/config_defaults.py:396`.
*   The WebSocket gateway is at `/gateway` in `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`). In `vite.config.js`, dev and preview proxies forward `/api` and `/gateway` to `http://127.0.0.1:5411`.
*   The readiness probe is at `GET /api/v1/ready` in `plexichat/src/api/routes/health.py:18`. Use `GET /api/v1/health` for the deep health check.

## Rate limits

Do not hard-code the old documentation values. The defaults in `plexichat/src/config_defaults.py:270` are:

| Scope | Limit | Window | Burst |
|-------|-------|--------|-------|
| Global | 25000 | 60 seconds | 5000 |
| User | 10000 | 60 seconds | 2500 |
| IP | 5000 | 60 seconds | 1500 |

The user scope also enforces `hourly_limit: 300000` and `daily_limit: 5000000`. If you change these limits, update the config file and the reverse proxy together.

## Directory structure

| Path | Purpose |
|------|---------|
| `registry/` | Declarative app catalog and manifest contracts. |
| `home/` | Universal PlexiSuite launcher and its data contract. |
| `shared/` | Navigation and context contracts shared by all surfaces. |
| `apps/` | Product-specific plans and contracts for each app home and workspace. |
| `../api/` | Shared Plexichat API client. App clients must use `PlexiAPI` conventions and return structured `{ error }` results. |
| `../../css/suite/` | Suite-level visual tokens and layout guidance. |

## Mount the suite surface

Mount the first suite surface inside the authenticated `app.html` shell. The surface must not assume that a chat channel is active and must not rewrite the existing chat DOM to render a suite home. A future route may use a dedicated HTML entry point, but the same app registry and navigation contracts must work in either host.

## Reuse loading primitives

Reuse the existing Plexichat loading primitives wherever possible. Do not create app-specific spinner markup or animation CSS. The shared implementation lives in `../ui/loading.js` and is re-exported by `../ui/index.js`:

*   `renderSpinner(size, variant)` for compact controls and toolbar actions.
*   `renderLoadingBlock(message, options)` for a route or workspace surface.
*   `renderInlineLoading(message, variant)` for section and status text.
*   `renderMenuLoading(message)` for the app switcher and menus.
*   `showElementLoading(container, message)` and `hideElementLoading(container)` for host containers that need an overlay.
*   Existing skeleton helpers for layouts with known final geometry.

Import these helpers through the existing UI boundary. Legacy global helpers are compatibility fallbacks, not a reason to duplicate the implementation. Escape loading text, mark the fetching region with `aria-busy="true"`, and expose status changes with `role="status"` or a polite live region. Respect the existing `prefers-reduced-motion` styles. Add a suite-specific loader to the shared UI system only when the shared primitives cannot express the state.

## Compatibility

Keep the following entry points during migration. They are compatibility adapters for embedded artifact flows. A full workspace uses the shared navigation context and registry, while a message attachment may still open an embedded editor:

*   `window.openPlexiscribe` and `window.createPlexiscribe`
*   `window.openPlexiscript` and `window.createPlexiscript`
*   `window.openWhiteboard` and `window.createWhiteboard`

## Current runtime boundary

The launcher is mounted by the main client entry point and uses the read-only `GET /suite/apps` and `GET /suite/home/recent` endpoints. It keeps the chat DOM mounted while you switch surfaces. Stash and Sum have live clients:

*   **PlexiStash** — `apps/plexistash/workspace.js` renders item workspaces for metadata, tags, note editing, version history, grants, and permission-checked download tickets. It is backed by the Stash REST API and `api/stash.js`.
*   **PlexiSum** — `apps/plexisum/workspace.js` renders through the lazy-loaded Univer engine and connects to the realtime fabric through `shared/sum-realtime.js` with gateway opcodes `64`–`67` and a revision-poll fallback. Edits are persisted through an IndexedDB client WAL in `shared/client-wal.js` and replayed on mount and reconnect.

This slice does not alter artifact migrations or the existing embedded editor entry points. Extend the launcher instead of bypassing the registry or creating a second loading system.

## Backend contracts

When you integrate a suite surface, use these verified contracts:

*   **OAuth PKCE.** To start an OAuth login, send `code_challenge` with `code_challenge_method: S256` to `GET /auth/oauth/{provider}/login`. The server requires the challenge and rejects other methods. See `plexichat/src/api/routes/auth/oauth.py:128`. To complete the login, send `code_verifier` to `POST /auth/oauth/{provider}/callback`. The server verifies it with `verify_pkce` at `plexichat/src/api/routes/auth/oauth.py:419`. The server checks `redirect_uri` against an exact allow-list in `plexichat/src/api/routes/auth/oauth.py:74` and binds the flow with an `HttpOnly` cookie `plexichat_oauth_state`.
*   **Presence.** `GET /users/{id}/presence` returns `404` when you are not the target user, a friend, or a member of a shared server. See `plexichat/src/api/routes/presence.py:379` and `_can_view_presence`. It does not return `offline` for strangers.
*   **Channel and message schemas.** Use `channel_type` for the channel type, not `type`, and pass `read_receipts_enabled` when needed. See `plexichat/src/api/schemas/servers.py:87`. `MessageResponse.read_by` is a list of `ReaderInfo` objects with `id`, `username`, and `avatar_url`. See `plexichat/src/api/schemas/messages.py:84`.
*   **Gateway opcodes and intents.** Required opcodes are `50 RATCHET_UPDATE` and `60`–`67` for artifacts and sums (`ARTIFACT_SUBSCRIBE`, `ARTIFACT_UNSUBSCRIBE`, `ARTIFACT_OP`, `ARTIFACT_SYNC`, `SUM_SUBSCRIBE`, `SUM_UNSUBSCRIBE`, `SUM_OP`, `SUM_SYNC`) in `plexichat/src/api/websocket/opcodes.py:40`. Required intents are `20 ARTIFACTS` and `21 SUMS` in `plexichat/src/core/events/types.py:120`.
*   **Missing routes.** Document and handle `POST /channels/{id}/messages/bulk-delete`, `GET /channels/{id}/messages/last-read`, `GET /media/proxy?url={url}` at `plexichat/src/api/routes/media.py:465`, `PATCH /webhooks/{id}` and `POST /webhooks/{id}/regenerate-token` at `plexichat/src/api/routes/webhooks.py:59`, and `PUT /users/@me/settings/bulk` at `plexichat/src/api/routes/settings.py:147`.
*   **Admin RBAC.** The server rejects wildcard `*` and `users.*` when you create or update a role and returns `400`. See `plexichat/src/api/routes/admin/roles.py:200`. Use the scopes defined in `plexichat/src/core/admin/permissions.py:42`.

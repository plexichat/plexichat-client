# PlexiSuite app surfaces

Each directory in this folder is a product surface, not a separate backend. Every app reuses Plexichat for authentication, artifact identity, storage, permissions, notifications, and realtime transport.

## Common app contract

Every app provides the same set of surfaces so users can learn one pattern and apply it everywhere:

*   **Home.** Shows recent, pinned, and shared items, plus templates, search, and the new-item flow.
*   **Workspace.** Provides the full editor or viewer with app-specific navigation, title, presence, share controls, and connection state.
*   **Empty state.** Explains the first-run experience and offers a creation action.
*   **Loading state.** Reuses the core primitives `renderSpinner`, `renderLoadingBlock`, `renderInlineLoading`, `renderMenuLoading`, `showElementLoading`, and `hideElementLoading` together with existing skeleton helpers. Do not add app-local spinner animation. Scope loading to the app or section that is fetching, preserve layout with a skeleton when appropriate, set `aria-busy`, and announce status text politely.
*   **Denied state.** Explains permission failures without leaking metadata.
*   **Unavailable state.** Explains configuration, license, or dependency constraints from the capabilities endpoint.
*   **Onboarding.** Guides first use and creates safe sample or template content.
*   **Settings.** Exposes app preferences. Do not duplicate account or security settings.
*   **Deep links.** Provides stable app and artifact routes.
*   **Embedded adapter.** Supports the optional chat attachment and editor compatibility mode when an app is opened from a message.

## Shared visual principles

All apps share the same shell tokens, typography, focus states, toast behavior, and accessibility rules. Each app still has a distinct accent color, icon, empty-state language, and toolbar vocabulary.

## Backend contracts

App-specific APIs must stay behind `PlexiAPI` conventions and return structured `{ error }` results like existing client helpers. Use these verified contracts:

*   **Channel creation.** Send `channel_type` with a value from `ChannelType` in `plexichat/src/api/schemas/servers.py:87`, not `type`. You can also send `read_receipts_enabled`, `topic`, `category_id`, and moderation fields.
*   **Message read state.** `MessageResponse.read_by` is `List[ReaderInfo]` where each `ReaderInfo` contains `id`, `username`, and `avatar_url` in `plexichat/src/api/schemas/messages.py:84` and `plexichat/src/api/schemas/messages.py:129`. Additional fields on `MessageResponse` include `deleted`, `mentions`, and `poll` with `poll_results`. When `deleted` is `true`, render a tombstone.
*   **Presence reads.** `GET /users/{id}/presence` returns `404` when you are not the target user, a friend, or a member of a shared server. See `plexichat/src/api/routes/presence.py:379`.
*   **OAuth.** The login flow requires `code_challenge` with `S256` at `GET /auth/oauth/{provider}/login` and `code_verifier` at the callback. See `plexichat/src/api/routes/auth/oauth.py:128`. The gateway uses `S256` only and rejects other `code_challenge_method` values.
*   **Realtime.** The gateway is at `/gateway` in `plexichat/src/api/websocket/gateway.py:261` and the readiness probe is at `GET /api/v1/ready` in `plexichat/src/api/routes/health.py:18`. Listen for opcodes `50` and `60`–`67` and intents `20 ARTIFACTS` and `21 SUMS`.
*   **Rate limits.** Default limits are `25000` global, `10000` per user, and `5000` per IP per `60` seconds with bursts `5000`/`2500`/`1500` in `plexichat/src/config_defaults.py:270`.
*   **Routes to handle.** Implement handling for bulk message deletion, `GET /media/proxy?url={url}` at `plexichat/src/api/routes/media.py:465`, webhook edits at `plexichat/src/api/routes/webhooks.py:59`, and `PUT /users/@me/settings/bulk` at `plexichat/src/api/routes/settings.py:147`.

## Infrastructure and config

The server binds with `server.host` at `plexichat/src/config_defaults.py:70`, exposes `api_prefix: /api/v1` at `plexichat/src/config_defaults.py:130`, configures TLS under `tls` at `plexichat/src/config_defaults.py:618`, and defaults the voice SFU to `aiortc` at `plexichat/src/config_defaults.py:396`. Deploy with Postgres `18-alpine`, Valkey `9.1.1`, and Python `3.14`.

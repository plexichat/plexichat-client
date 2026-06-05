# JavaScript Modules

Frontend JavaScript for the Plexichat web client.

## Architecture

The client is a browser-side application that:

- receives its runtime API and gateway URLs from `app.html`
- initializes `PlexiAPI` with `PlexiAPI.init(apiUrl, token)`
- talks directly to the Plexichat HTTP API and WebSocket gateway
- uses IndexedDB and in-memory state to reduce reload cost

## Important modules

### Core

| Module | Purpose |
|--------|---------|
| `app.js` | Main application bootstrap |
| `api.js` | REST client, caching, invalidation, and helper methods |
| `state.js` | `AppState` and IndexedDB caching helpers |
| `ui.js` | Shared UI helpers such as toasts, modals, context menus, and escaping helpers |
| `websocket.js` | Real-time gateway connection and event dispatch |
| `channel-ratchet.js` | `PlexiRatchet`: Web Crypto HKDF + AES-GCM implementation of the server-managed v3 message ratchet |

### Feature-focused modules

| Module | Purpose |
|--------|---------|
| `servers.js` | Server list and server actions |
| `channels.js` | Channel loading and selection |
| `messages.js` | Message loading, rendering bridges, and message cache TTL helpers |
| `members.js` | Member list and moderation UI |
| `friends.js` | Relationship and friend flows |
| `settings.js` | Settings page behavior, local persistence, and cloud sync |
| `notifications.js` | Browser and in-app notification helpers |
| `voice.js` | Voice, video, and screen-share support |
| `mobile.js` | Mobile-specific interactions |
| `features.js` | Feature expansion UI including the `channel_ratchet_encryption` license gate |
| `crypto.js`, `mentions.js`, `telemetry.js` | Support modules used by the app |

## `api.js`

`PlexiAPI` is the central REST client.

### Current cache TTL defaults

The current `_cacheTTL` map includes these key defaults:

- `/users/@me` - 5 minutes
- `/users/@me/features` - 10 minutes
- `/users/@me/settings` - 5 minutes
- `/servers` and `/servers/` - 5 minutes
- `/relationships/@me` - 5 minutes
- `/users/` and `/channels/` - 5 minutes
- `/health` - 30 seconds
- `/status` - 10 seconds
- default fallback - 1 minute

These values can still be adjusted at runtime with `PlexiAPI.configureCacheTTL(...)`.

### Other current behaviors

- duplicate in-flight GET requests are deduplicated
- related caches are invalidated after mutations
- `getUsersBatch(...)` is available for grouped user fetches

## `websocket.js`

The WebSocket client handles current events such as:

- `MESSAGE_CREATE`
- `MESSAGE_UPDATE`
- `MESSAGE_DELETE`
- `PRESENCE_UPDATE`
- `RELATIONSHIP_ADD`
- `RELATIONSHIP_REMOVE`
- `VOICE_STATE_UPDATE`

## `state.js`

`state.js` maintains `AppState` and the IndexedDB caches used for users, servers, channels, and messages.

Important exported helpers include functions such as:

- `cacheUser(...)` / `getCachedUser(...)`
- `cacheServers(...)` / `getCachedServers(...)`
- `cacheChannels(...)` / `getCachedChannels(...)`
- `cacheMessages(...)` / `getCachedMessages(...)`
- `clearCache()` for broader client-side cache cleanup

## Settings and theming

`settings.js` currently supports both local persistence and cloud-synced settings.

Examples of settings actively handled in the current code include:

- `theme`
- `accent_color`
- `font_size`
- `compact_mode`
- `layout_mode`
- `personal_notes`
- notification, privacy, and session-related preferences

The current theme values used by the UI are:

- `ocean`
- `dark`
- `midnight`
- `forest`
- `light`
- `sunset`
- `nord`

## Message cache TTL helper

`messages.js` exposes `window.setMessagesCacheTTL(...)`, which delegates to the state-layer cache TTL controls.

## Error handling

API helpers return structured error objects when a request fails, so callers should continue checking `result.error` before using a response payload.

# JavaScript modules

This directory contains browser-side code for the PlexiChat web client. The client loads runtime config from `app.html` and the `plexichat-config` dataset, then calls `PlexiAPI.init(apiUrl, token)` at boot.

## Architecture

The client uses the following flow:

1.  `api/index.js` reads `data-api-url` and `data-ws-url` from the `plexichat-config` element.
2.  `PlexiAPI` sends REST requests to `GET /api/v1/...`.
3.  `WebSocketManager` handles real-time events over `ws(s)://.../gateway`.
4.  `AppState` and IndexedDB cache users, servers, channels, and messages.

## Entry points

| File | Description |
|------|-------------|
| `entry-main.js` | Main app bundle. Imports all modules listed below. |
| `entry-login.js` | Login page bundle. |
| `entry-register.js` | Registration page bundle. |
| `entry-oauth-callback.js` | OAuth callback bundle. |
| `entry-settings.js` | Settings page bundle. |
| `entry-suite.js` | Suite launcher bundle. |
| `app.js` | App bootstrap and routing. |
| `config-bootstrap.js` | Validates the runtime config and applies the default server, version, and layout mode before first paint. |

## Core modules

| Module | Description |
|--------|-------------|
| `api.js` | Barrel that re-exports `api/index.js`. |
| `api/` | Domain modules (core, auth, messages, artifacts, and more). |
| `state.js` | `AppState` and IndexedDB helpers. |
| `ui.js` | Toasts, modals, context menus, and HTML escaping. |
| `websocket.js` | Gateway connection and opcode routing. |
| `websocket-dispatch.js` | Dispatch handler for gateway events. |
| `channel-ratchet.js` | HKDF + AES-GCM ratchet for `channel_ratchet_encryption`. |

## Feature modules

| Module | Description |
|--------|-------------|
| `servers.js` | Server list and actions. |
| `channels.js` | Channel loading and selection. |
| `messages.js` | Message UI and cache TTL helper. |
| `members.js` | Member list and moderation UI. |
| `friends/` | Relationships and friend flows. |
| `settings/` | Settings UI and sync. |
| `notifications.js` | Browser and in-app notifications. |
| `voice.js` | Voice, video, and screen sharing. |
| `mobile.js` | Mobile drawer and navigation. |
| `features/` | Feature expansion UI (bookmarks, threads, and more). See `features/README.md`. |
| `artifacts.js` | Artifacts pane and inline cards. |
| `artifact-editor.js` | Code editor (CodeMirror 6) with live autosave. |
| `artifact-panel.js` | Artifact panel shell. |
| `whiteboard.js` | Canvas whiteboard artifact. |
| `plexiscribe.js` | Rich-text OT editor. |
| `plexiscript.js` | Script editor. |
| `crypto.js`, `mentions.js`, `telemetry.js` | Support helpers. |

## PlexiAPI (`api/`)

`PlexiAPI` is the REST client. Import it from `api.js` and call `PlexiAPI.request(method, endpoint, data)`. Always check `result.error` before reading `result.data`.

### Initialize the client

```js
PlexiAPI.init(apiUrl, token);
```

Pass the base URL including `/api/v1`. Pass `null` for cookie-based authentication.

### Caching

`PlexiAPI` caches `GET` responses in memory and in `localStorage`, deduplicates in-flight `GET` requests, and invalidates related caches after mutations. To change TTLs at runtime, call `configureCacheTTL({...})`.

Default TTLs (see `api/cache.js:104`):

| Pattern | TTL |
|---------|-----|
| `/users/@me` | 60 s |
| `/users/@me/features` | 60 s |
| `/users/@me/settings` | 60 s |
| `/servers`, `/servers/` | 60 s |
| `/relationships/@me` | 60 s |
| `/users/`, `/channels/` | 60 s |
| `/health` | 30 s |
| `/status` | 10 s |
| `/version` | 600 s |
| Default | 60 s |

### Common helpers

*   `getMe()`, `getServers()`, `getChannels(serverId)`
*   `getMessages(channelId)`, `sendMessage(channelId, data)`
*   `getArtifacts(filters)`, `createArtifact(body)`
*   `getCapabilities()` — Feature availability

## `artifacts.js`

Use `ArtifactsPane` for the right-side drawer:

*   `init()` — Wire controls and track scope.
*   `togglePane()`, `openPane()`, `isOpen()`
*   `refresh()` — Reload capabilities and list.
*   `isArtifactMessage(message)` — Check whether a message is an artifact.
*   `renderInlineArtifactCard(message)` — Return card HTML for the transcript.
*   `serializeArtifactMessages(messages)` — Export entries.
*   `getScope()` — Resolve `conversation_id` and `channel_id`.

Filter by type, search query, `recorded`, and `has_transcript`. Group cards by type header and show capability notices from `getCapabilities()`.

## `artifact-editor.js`

Open the editor with:

*   `window.openArtifactEditor(artifact)`
*   `window.openArtifactEditorForAttachment(artifactId, message, attachmentId)`
*   `ArtifactEditor.init()` — Wire globals at app start.

The editor uses CodeMirror 6 and autosaves on debounce (~1 s) via opcode 62. Subscribe with `WebSocketManager.subscribeArtifact(id)` (opcode 60), unsubscribe with opcode 61, and apply remote ops only when `rev` is newer than the local revision.

Autosave persists over REST *before* it broadcasts the op, and commits the revision the server echoes back (falling back to `state.rev + 1`), so the local chain stays in lockstep with the server's atomic `rev` guard. A `409` re-fetches and re-bases: matching content is acknowledged as saved, a genuinely newer revision wins last-write-wins with the local text stashed on the conflict bar.

## `whiteboard.js`

Open the whiteboard with:

*   `window.openWhiteboard(artifact)`
*   `window.createWhiteboard(scope)`

Drawing uses pointer events. Strokes are broadcast as `ARTIFACT_OP` with `op_type: "stroke"`, cursors as `op_type: "cursor"` (throttled to 50 ms). Snapshots are persisted to `payload.board` every 10 s and on close (`payload.snapshot` is only a legacy read fallback). The editor is read-only when the user lacks the `artifact.edit` permission.

## `plexiscribe.js` (OT editor)

The `plexiscribe` artifact uses block-level operational transformation (OT). The engine is in `plexiscribe/ot.js`. Ops are sent over opcode 62 and synced over opcode 63. Concurrent edits are resolved without last-write-wins for text, snapshots are persisted every 10 s, and `replace_all` is supported.

## `websocket.js`

Connect to `/gateway` with `WebSocketManager.connect()` and identify with intents `3178495`. This value includes intents 20 and 21 for artifacts and PlexiSum.

The client negotiates a short-lived gateway ticket via `POST /auth/ws-ticket` and falls back to the bearer token only if the ticket endpoint is unavailable. See `websocket.js:982`.

Key opcodes (see `websocket.js:14`):

| Opcode | Name | Description |
|--------|------|-------------|
| 0 | `DISPATCH` | Server dispatch. |
| 1 | `HEARTBEAT` | Client heartbeat. |
| 2 | `IDENTIFY` | Client identify. |
| 3 | `PRESENCE_UPDATE` | Presence update. |
| 10 | `HELLO` | Server hello. |
| 11 | `HEARTBEAT_ACK` | Heartbeat acknowledgement. |
| 20 | `VOICE_CONNECT` | Voice connect. |
| 21 | `VOICE_DISCONNECT` | Voice disconnect. |
| 40 | `TYPING_START` | Typing started. |
| 41 | `TYPING_STOP` | Typing stopped. |
| 50 | `RATCHET_UPDATE` | Channel ratchet rotation. |
| 60 | `ARTIFACT_SUBSCRIBE` | Subscribe to artifact fabric. |
| 61 | `ARTIFACT_UNSUBSCRIBE` | Unsubscribe from artifact fabric. |
| 62 | `ARTIFACT_OP` | Artifact operation. |
| 63 | `ARTIFACT_SYNC` | Artifact sync. |
| 64 | `SUM_SUBSCRIBE` | Subscribe to PlexiSum workbook. |
| 65 | `SUM_UNSUBSCRIBE` | Unsubscribe from PlexiSum workbook. |
| 66 | `SUM_OP` | PlexiSum operation. |
| 67 | `SUM_SYNC` | PlexiSum sync. |
| 68 | `ARTIFACT_OP_REJECTED` | Artifact op rejected (stale revision). |

Dispatch events include `MESSAGE_CREATE`, `MESSAGE_UPDATE`, `MESSAGE_DELETE`, `PRESENCE_UPDATE`, `RELATIONSHIP_ADD`, and `VOICE_STATE_UPDATE`.

## `state.js`

Global state is stored in `AppState` and cached to IndexedDB for fast reload.

Helper functions:

*   `cacheUser()`, `getCachedUser()`
*   `cacheServers()`, `getCachedServers()`
*   `cacheChannels()`, `getCachedChannels()`
*   `cacheMessages()`, `getCachedMessages()`
*   `clearCache()` — Clear client-side caches.

## Settings and theming

Handle these settings in `settings/`:

*   `theme`, `accent_color`, `font_size`
*   `compact_mode`, `layout_mode`
*   `personal_notes`, notification and privacy preferences

Available theme values: `ocean`, `dark`, `midnight`, `forest`, `light`, `sunset`, `nord`, `abyss`.

## Message cache TTL helper

To override the message cache TTL at runtime, call:

```js
window.setMessagesCacheTTL(ms);
```

This delegates to the state-layer cache controls defined in `messages.js`.

## Error handling

`PlexiAPI` never throws on API failure. Instead, it returns `{ error: { code, message } }`. Always check `result.error` before reading the payload — a call site that skips the check reads the error object as if it were the payload. The audit-log server filter in `features/reports.js` did exactly that: it handed `{ error }` to its renderer, whose `entries.map` threw and left the list stale, until it was fixed to answer the error first. The thread drawer's join, leave, archive, lock and delete actions made the same mistake in a subtler way: each awaited its call and then toasted success unconditionally, so a refused action advertised a change that never landed. They now route through `runThreadAction`, which inspects the result first.

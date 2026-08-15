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
| `friends/` | Relationship and friend flows (ES module) |
| `settings.js` | Settings page behavior, local persistence, and cloud sync |
| `notifications.js` | Browser and in-app notification helpers |
| `voice.js` | Voice, video, and screen-share support |
| `mobile.js` | Mobile-specific interactions |
| `features/` | Feature expansion UI including the `channel_ratchet_encryption` license gate (ES module) |
| `artifacts.js` | Artifacts pane (right-side drawer), inline artifact cards, capability notices, and export serialization |
| `artifact-editor.js` | Code/text artifact editor (CodeMirror 6) with live collaborative autosave over the WS artifact fabric |
| `whiteboard.js` | Collaborative multi-user freehand whiteboard artifact (Canvas 2D) over the WS artifact fabric |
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

## `artifacts.js` — Artifacts pane

The Artifacts pane is a right-side drawer that surfaces the backend **Artifacts**
feature (voice calls, whiteboards, uploads, files, and transcripts) for the
current scope. `ArtifactsPane` exposes:

- `init()` — wires the pane controls and tracks the active scope
- `togglePane()` / `openPane()` — show/hide the drawer
- `refresh()` — reload capabilities and the artifact list
- `isOpen()` — whether the drawer is currently visible
- `isArtifactMessage(message)` — true when a message is an artifact message
- `renderInlineArtifactCard(message)` — HTML for the inline transcript card
- `serializeArtifactMessages(messages)` — map artifact messages to export entries
- `getScope()` — resolve the `conversation_id` / `server_id` / `channel_id` pair

### API helpers

`api.js` adds artifact methods that mirror the backend REST surface and return
`{error}` on failure (matching the rest of the client):

- `PlexiAPI.getArtifacts(filters)` — list with type/status/recorded/transcript
  search, `sort_by` / `sort_order`, and scope filters
- `PlexiAPI.getArtifact(id)` — fetch one artifact
- `PlexiAPI.createArtifact(body)` — create an artifact
- `PlexiAPI.updateArtifact(id, body)` — patch an artifact
- `PlexiAPI.deleteArtifact(id)` — delete an artifact
- `PlexiAPI.convertUpload(body)` — convert an attachment into an `UPLOAD` artifact
- `PlexiAPI.getCapabilities()` — per-feature availability state (existing helper)

### Pane behavior

- **Filters** — a type segmented control (All / Voice / Whiteboard / Upload /
  Transcript / File), a free-text search over title/summary, a *Recorded only*
  toggle, a *Has transcript* toggle, and a sort dropdown (Newest / Oldest /
  Duration / Type).
- **Grouping** — cards are visually grouped under per-type section headers.
- **Cards** — each card shows a type icon, title, author + timestamp, and
  type-specific meta: voice/transcript show duration plus recorded/transcript
  badges; whiteboards show participant count and a live pulse; uploads/files show
  content type and size. Clicking a voice/transcript card scrolls to and
  highlights its inline message in `#messages-list` (via `metadata.artifact_id`);
  other types open a detail modal.
- **Capability notices** — on open the pane calls `getCapabilities()` and, for
  any feature that is not `available`, shows an inline notice using the
  capability `state` + `message` (e.g. *Transcription is disabled in the server
  configuration* for `disabled_by_config`, *requires a license* for
  `disabled_by_license`, *Whisper not installed* for `dependency_missing`).
- **Permission-gated UI** — the *New artifact* button is hidden in DM/notes
  contexts; delete actions inside the detail modal are hidden when the backend
  would reject them, and failures surface as error toasts.

### Inline rendering and export

Messages emitted with `message_type === "artifact"` (or a
`metadata.artifact_id`) render as a distinct rich card in the transcript via
`renderInlineArtifactCard`. `serializeArtifactMessages` maps those messages to
export entries `{ type, title, recorded, has_transcript, artifact_id, timestamp }`,
and the transcript export modal reports how many artifact entries are included.

## `artifact-editor.js` — Code/text editor

A live, collaborative editor for `file` / `upload` / text artifacts, built on
**CodeMirror 6**. It is the editor that G12's "Edit as text artifact" flow opens
via `window.openArtifactEditorForAttachment`.

### Entry points

- `window.openArtifactEditor(artifact)` — open the editor for a fully-loaded
  artifact object (the artifacts pane and other modules call this directly).
- `window.openArtifactEditorForAttachment(artifactId, message, attachmentId)`
  — fetch the artifact by id via `PlexiAPI.getArtifact` and then open it.
- `ArtifactEditor.init()` — wires the `window` entry points (called from
  `app.js` bootstrap).

### Behavior

- **Language mapping** — the artifact payload language, filename extension, or
  title extension is mapped to a CodeMirror language: python, javascript/
  typescript, json, markdown, go, rust, sql, yaml, html, css (plus plaintext).
  This mirrors the backend `editor.allowed_languages` config. The language can
  be changed at runtime from the toolbar dropdown.
- **Autosave** — on every local edit (debounced ~1s) the editor sends an
  `ARTIFACT_OP` (opcode 62) over the WebSocket fabric with
  `{ op_type: "edit", content, language, rev }` using a monotonic revision, and
  also persists the change via `PlexiAPI.updateArtifact(id, { payload: {...} })`.
  A manual **Save** button (and `Ctrl/Cmd+S`) flushes immediately.
- **Live collaboration** — on open the connection subscribes via
  `WebSocketManager.subscribeArtifact(id)` (opcode 60) and unsubscribes on
  close (opcode 61). Incoming `ARTIFACT_OP` / `ARTIFACT_SYNC` frames (opcodes 62
  / 63) are handled by `ArtifactEditor.handleRemoteOp` / `handleRemoteSync` and
  applied last-write-wins: a remote op is only applied when its `rev` is strictly
  newer than the local revision. A transient "live" indicator shows when a
  remote edit arrives.
- **Read-only mode** — when the current user is not the artifact author and
  lacks the `artifact.edit` permission, the editor opens read-only
  (`EditorState.readOnly` + `EditorView.editable.of(false)`); the Save button is
  hidden and editing keystrokes are ignored.
- **Theme** — the editor follows the client theme; in dark mode it applies the
  One Dark theme.

### WebSocket helpers (in `websocket.js`)

- `WebSocketManager.subscribeArtifact(id)` / `unsubscribeArtifact(id)` — opcodes 60 / 61.
- `WebSocketManager.sendArtifactOp(id, opType, data)` — opcode 62, emitted as
  `{ op, d: { artifact_id, op: { op_type, ...data } } }`.
- The gateway dispatches incoming `ARTIFACT_OP` / `ARTIFACT_SYNC` directly to
  `ArtifactEditor` when the editor is loaded.


### Convert to artifact

Right-clicking a message that has an attachment adds two context-menu actions
(implemented in `modules/messages/message-actions.js`):

- **Convert to artifact** — calls `PlexiAPI.convertUpload({ attachment_id, title, ...scope })`
  with the resolved attachment id (parsed from the `/api/v1/media/attachments/{id}` URL)
  and the current scope (`conversation_id` for DMs, otherwise `server_id` +
  `channel_id`). On success the message object in `AppState.messages` is upgraded to an
  artifact message (`message_type: "artifact"`, `metadata.artifact_id`, `artifact_title`),
  the single message element is re-rendered in place as an artifact card via
  `MessageRenderer.createMessageElement`, and the artifacts pane is refreshed if it is
  open. Success/failure is reported with a toast. API errors are never swallowed.
- **Edit as text artifact** — only for text-like files (`.txt/.md/.json/.py/.js/.ts/.go/.rs/.sql/.yaml/.yml/.html/.css/.csv`
  up to 256 KB) that are not yet artifacts. If the message is already an artifact the
  editor opens immediately; otherwise a **Convert to edit** modal
  (`#convert-to-edit-modal`, "This file isn't an artifact yet. Convert it to an artifact
  to edit?") asks for permission. On *Convert & Edit* the attachment is converted, the
  message re-renders as an artifact card, and the editor is opened via
  `window.openArtifactEditorForAttachment(artifactId, message, attachmentId)` (G13). If
  the editor global is not yet wired up, the flow falls back to opening the artifact
  detail modal — the conversion itself has already succeeded and the message re-renders
  as an artifact card either way.

The convert flow is fully self-contained: it does not depend on the editor (G13) being
present to function, and there are no stub fallbacks.

## `whiteboard.js` — Collaborative whiteboard

A live, multi-user freehand whiteboard artifact built on the native Canvas 2D API.
It is a first-class `whiteboard` artifact and reuses the code editor's real-time
fabric (`ARTIFACT_SUBSCRIBE` 60 / `ARTIFACT_UNSUBSCRIBE` 61 / `ARTIFACT_OP` 62 /
`ARTIFACT_SYNC` 63).

### Entry points

- `window.openWhiteboard(artifact)` — opens the whiteboard view for an existing
  `whiteboard` artifact, subscribes, loads the last `payload.snapshot`, and renders
  incoming `stroke`/`cursor` ops live.
- `window.createWhiteboard(scope?)` — resolves the scope, calls
  `PlexiAPI.createArtifact({ artifact_type: "whiteboard", ... })` and opens it. Gated
  by the `artifacts_whiteboard` capability; if unavailable it shows the capability
  notice and refuses to start.
- `WhiteboardManager.init()` is invoked from `app.js` during startup (alongside
  `ArtifactsPane.init()` and `ArtifactEditor.init()`) so the `window.openWhiteboard`
  / `window.createWhiteboard` globals exist. The module is also imported by
  `entry-main.js` to register the ESM chunk.

### Behavior

- **Drawing** — pointer events draw freehand strokes. On `pointerup` the stroke
  geometry is broadcast as `ARTIFACT_OP` op_type `stroke` (`{ points, color, width,
  actor_id }`) and applied immediately by other subscribers via `drawRemoteStroke`.
- **Live cursors** — the local pointer is throttled (50ms) and sent as op_type
  `cursor`; remote cursors render on the transparent overlay canvas with a
  deterministic per-user colour and name label, expiring after inactivity.
- **Snapshot persistence** — the board is serialized to a PNG data URL and stored in
  `payload.snapshot`, flushed via `updateArtifact` every 10s and on close. On open the
  client also sends op_type `snapshot_request` and applies any newer `ARTIFACT_SYNC`
  snapshot (`payload.snapshot`).
- **Read-only** — opens read-only when the user lacks `artifact.edit` (mirrors the code
  editor): no drawing, no save/clear affordances, no cursor broadcast.
- **Lifecycle** — subscribes on open, unsubscribes on close, clears remote cursors, and
  flushes a final snapshot. Remote ops are routed from `websocket.js` to
  `WhiteboardManager.handleRemoteOp` / `handleRemoteSync` keyed by artifact id.

The module is fully implemented with no stubs.

## `plexiscribe.js` — Collaborative document editor (OT)

PlexiScribe is the rich-text word processor (`plexiscribe` artifact). It renders
through `ArtifactPanel` as a modal editor and is the target of the PlexiSuite
workspace "Open in PlexiScribe" action.

### Co-editing model

Concurrent edits are merged with **block-level operational transform** rather
than last-writer-wins. The model lives in `plexiscribe/ot.js` (DOM-free, so it
runs under `node --test`):

- The document is an ordered list of blocks, each with a stable `id` plus
  `type` / `content` / `styles` / `marks`.
- A **text op** is an atomic retain/insert/delete component list keyed by block
  id (the same representation as the well-known `ot.js`); **structural ops** are
  single `ins_block` / `del_block` / `set_type` / `set_style` ops.
- **Inline formatting** (bold/italic/underline/strike/sup/sub/color/highlight/
  font/size/link) is carried as single-key mark ranges (`set_marks` ops). A
  `set_marks` op resolves same-key overlap by Lamport clock (order-independent),
  and `transform` splits a mark range around concurrent text insertions because
  inserted text carries no mark — so `transform` returns op *lists*, and the
  client (`createOtClient.receiveRemote`) transforms both the remote op and the
  pending queue as lists.
- `transform(a, b, base)` returns `[a', b']` (lists of ops) with the standard
  convergence property, and a Lamport `(clock, client_id)` tiebreak makes
  same-position inserts order deterministically across clients.

On every local edit the editor diffs the DOM against the model
(`diffBlocks`), applies the resulting ops optimistically, and ships them over
opcode 62 (`sendArtifactOp`). Incoming remote ops are transformed against the
pending queue before application (`createOtClient.receiveRemote`), so two users
typing in different paragraphs (or the same paragraph) merge without clobbering.
The server assigns each persisted op a `seq` and echoes it back so the actor can
commit its optimistic edit; late joiners replay the persisted op log in `seq`
order on `ARTIFACT_SYNC`.

A periodic full-document snapshot (`persistSnapshot`, every 10s) and the
`replace_all` op remain as the authoritative reconciliation path (restore /
subscribe), complementing the granular OT path. Block styles and inline marks
are serialized into the document XML (`serializeToContentXml`) so formatting
survives a save/reload round-trip; the editor renders marks back to inline
DOM in `editor.js` and re-extracts them on each edit.

Unit coverage for the OT engine lives in `tests/unit/plexiscribe-ot.test.mjs`
and `tests/unit/plexiscribe-marks.test.mjs`, including randomized multi-seed
convergence for both text and mark interleavings.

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

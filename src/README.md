# Source Files

This directory contains all source files for the Plexichat web client, processed by Vite.

## Structure

```
src/
+-- index.html             # Login page (Vite HTML entry)
+-- app.html               # Main application (Vite HTML entry)
+-- register.html          # Registration page (Vite HTML entry)
+-- settings.html          # User settings page (Vite HTML entry)
+-- forgot-password.html   # Password reset request (Vite HTML entry)
+-- reset-password.html    # Password reset confirm (Vite HTML entry)
+-- error.html             # Generic error page (Vite HTML entry)
+-- oauth-callback.html    # OAuth redirect handler (Vite HTML entry)
+-- favicon.svg            # Source favicon (also copied to public/)
+-- robots.txt             # Source robots.txt (also copied to public/)
+-- css/
|   +-- themes/            # Theme definitions
|   +-- utilities/         # Utility classes
|   +-- entry-main.css     # Main CSS entry point
+-- js/
    +-- api.js             # REST API client
    +-- app.js             # Main application logic
    +-- bot-interaction.js # Bot interaction UI handlers
    +-- channels.js        # Channel CRUD operations
    +-- crypto.js          # Cryptography and blind indices helpers
    +-- entry-login.js     # Login HTML page entry script
    +-- entry-main.js      # Main application page HTML entry script
    +-- entry-oauth-callback.js # OAuth login redirect script
    +-- entry-register.js  # Register HTML page entry script
    +-- entry-settings.js  # Settings HTML page entry script
    +-- features/            # Feature expansion UI (ES module)
    +-- friends/           # Friends & relationships manager (ES module)
    |   +-- index.js       # Main entry, initFriendModalTabs, loadRelationships, renderFriendsList
    |   +-- types.js       # Shared JSDoc @typedef
    |   +-- qr.js          # QRScanner, generateFriendQRCode
    |   +-- lists/         # Friend list rendering
    |   |   +-- friends.js # createFriendItem
    |   |   +-- requests.js # createFriendRequestItem, createOutgoingRequestItem
    |   |   +-- dms.js     # loadDMChannels
    |   |   +-- blocked.js # createBlockedItem
    |   |   +-- self.js    # createSelfItem
    |   +-- notes/         # Personal notes
    |   |   +-- index.js   # openPersonalNotes, loadPersonalNotes, getPersonalNotes, savePersonalNotes
    |   |   +-- cloud.js   # loadPersonalNotesFromCloud, sendPersonalNote
    |   |   +-- render.js  # createNoteHTML, setupNoteEventHandlers, startEditNote, deleteNote
    |   +-- actions/       # Friend actions
    |   |   +-- requests.js # sendFriendRequest, accept/decline/cancelFriendRequest
    |   |   +-- friendship.js # removeFriend
    |   |   +-- blocking.js # blockUser, unblockUser
    |   |   +-- dm.js      # openDM
    |   +-- profile/       # User profile
    |   |   +-- index.js   # showUserProfile, loadUserInfo
    |   +-- events/        # WebSocket event handlers
    |   |   +-- index.js   # handleRelationshipAdd/Remove, handlePresenceUpdate, formatStatusText
    |   +-- context-menu.js # showFriendContextMenu, showReportUserModal, submitUserReport
    +-- join.js            # Server invites and join handlers
    +-- login.js           # Core login controller logic
    +-- members.js         # Server members interface
    +-- mentions.js        # Mentions & highlighting parsing
    +-- messages.js        # Chat message formatting & handling
    +-- mobile.js          # Mobile layout and touch mechanics
    +-- notifications.js   # Browser & in-app notifications
    +-- servers.js         # Server (guilds) list and operations
    +-- settings-bots.js   # Bot settings configuration
    +-- settings.js        # Account settings controller
    +-- state.js           # Application state & IndexedDB caching
    +-- telemetry.js       # Client telemetry metrics logging
    +-- theme-init.js      # Early theme/layout stylesheet variables injector
    +-- ui.js              # Shared UI components (toasts, modals, themes)
    +-- voice.js           # Voice, video & screen share (WebRTC gateway)
    +-- websocket.js       # Real-time WebSocket connection gateway
    +-- whiteboard.js      # Collaborative multi-user whiteboard artifact
    ```

## Vite Build

Files in this directory are processed by Vite:
- **HTML files** are used as primary entry points. Vite processes them, finds all
  `<script type="module">` and `<link rel="stylesheet">` references, processes and hashes the
  assets, and rewrites the HTML to use the hashed filenames.
- JavaScript modules are bundled with tree-shaking and minification.
- CSS is processed and bundled.
- Output goes to `dist/` with hashed filenames for assets.

## HTML Entry Points

Each `.html` file is a complete, self-contained HTML5 document (no Jinja2 templating).
They were converted from the old `templates/` Jinja2 files as part of the migration to a
static Vite + Nginx-hosted architecture.

Key patterns in each HTML file:
- `<script type="module" src="/js/theme-init.js"></script>` -- **first** script in `<head>`,
  applies theme and layout before render to prevent flash of wrong theme.
- `<script>window.PLEXICHAT_DEFAULT_SERVER = '';</script>` -- plain script at top of `<body>`,
  sets the default API server URL (overridden by `localStorage.plexichat_server_address`).
- `<link rel="stylesheet" href="/css/entry-main.css">` -- main stylesheet.
- Page-specific `<script type="module" src="/js/entry-*.js">` at the bottom of `<body>`.

## Theme Initialisation

`theme-init.js` runs immediately on load (before `DOMContentLoaded`) to:
1. Read `plexichat-theme` and `plexichat-accent` from `localStorage`.
2. Set `data-theme` and `data-layout-mode` attributes on `<html>`.
3. Apply CSS custom properties (`--accent`, `--accent-rgb`, etc.) to the document root.
4. Apply the layout class to `<body>` when it is available.

This prevents the flash of wrong theme or layout that would occur if theme application was
deferred until after the main JS bundle loaded.

## Public Directory

`public/favicon.svg` and `public/robots.txt` are copied verbatim to `dist/` without any
processing. They are served at `/favicon.svg` and `/robots.txt` by Nginx.

The originals also live in `src/` -- `public/` contains copies used by Vite's `publicDir`.

## Theming

The client supports light/dark themes and custom accent colours. Theme settings are:
- Stored locally in `localStorage` for instant loading.
- Synced to cloud via the Settings API for cross-device consistency.

See `css/index.md` and `js/index.md` for more details.

## Artifacts Pane

The web client renders a right-side **Artifacts** drawer (toggled from the channel
header) that lists voice calls, whiteboards, uploads, files, and transcripts for the
current conversation / channel / server. It is backed by the backend Artifacts API
(`GET/POST/PATCH/DELETE /api/v1/artifacts`, `/artifacts/convert-upload`, and
`GET /api/v1/capabilities`).

- **Filters** — type segmented control (All / Voice / Whiteboard / Plexiscribe /
  Plexiscript / Plexisum / Plexistash / Upload / File / Other), free-text search, and a
  sort dropdown (Newest / Oldest / Duration / Type).
- **Cards** — grouped by type under section headers; each card shows a type icon, title,
  author + timestamp, and type-specific meta (voice: duration + recorded/transcript
  badges; whiteboard: participant count + live pulse; upload/file: content type + size).
- **Inline rendering** — artifact messages (`message_type === "artifact"` with
  `metadata.artifact_id`) render as a rich card in the transcript; clicking a
  voice/transcript card scrolls to and highlights its inline message.
- **Capability notices** — on open the pane calls `getCapabilities()` and renders inline
  notices for any feature that is not `available` (config-disabled, license-missing, or
  dependency-missing), using the backend `state` + `message`.
- **Export** — artifact messages are serialized as entries
  `{ type, title, recorded, has_transcript, artifact_id, timestamp }`, and the transcript
  export modal reports how many artifact entries are included.

### Code/text editor

`file`, `upload`, and text artifacts can be opened in a full collaborative editor
(CodeMirror 6) via `window.openArtifactEditor(artifact)` or
`window.openArtifactEditorForAttachment(artifactId, message, attachmentId)` (the
flow G12's "Edit as text artifact" uses). The editor autosaves debounced edits
over the WebSocket artifact fabric (`ARTIFACT_OP`, opcode 62) and persists them
via `updateArtifact`, applies remote edits last-write-wins, and opens read-only
when the user lacks `artifact.edit`. See `js/README.md` (Code/text editor) for
the details.

See `js/README.md` (Artifacts pane) for the API surface and module details.

### Whiteboard

`whiteboard` artifacts are a live, multi-user freehand canvas built on the native
Canvas 2D API. Open one with `window.openWhiteboard(artifact)` (used by the
artifacts pane card) or start a new one with `window.createWhiteboard(scope?)`.
The create button in the artifacts pane opens a small menu exposing the
whiteboard flow (gated by the `artifacts_whiteboard` capability — the action is
disabled and a capability notice is shown when the feature is unavailable).

- **Drawing** — pointer events draw freehand strokes; on stroke end the geometry
  is broadcast as an `ARTIFACT_OP` op_type `stroke` and applied immediately by
  other subscribers. The canvas is a stacked pair: an opaque drawing surface plus
  a transparent overlay for remote cursors.
- **Live cursors** — the local pointer is throttled (50ms) and sent as an
  `ARTIFACT_OP` op_type `cursor`; remote cursors are rendered on the overlay with
  a deterministic per-user colour and name label, and expire after inactivity.
- **Snapshot persistence** — the board is serialized to a PNG data URL stored in
  `payload.snapshot` and flushed via `updateArtifact` every 10s and on close, so a
  reopened whiteboard restores the last saved board. On open the client also sends
  an `ARTIFACT_OP` op_type `snapshot_request` and applies any newer authoritative
  `ARTIFACT_SYNC` snapshot.
- **Capability gating** — `createWhiteboard` checks `getCapabilities()`; if
  `artifacts_whiteboard.state` is not `available` it shows the capability notice
  and refuses to start, reusing the artifacts pane notice style.
- **Read-only** — opens read-only (no drawing, no save/clear, no cursor broadcast)
  when the user lacks the `artifact.edit` permission, mirroring the code editor.
- The module subscribes (opcode 60) on open and unsubscribes (opcode 61) on close,
  wiring into the same `ARTIFACT_OP`/`ARTIFACT_SYNC` routing as the code editor.

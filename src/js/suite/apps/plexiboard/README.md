# PlexiBoard

PlexiBoard is the visual collaboration app in PlexiSuite. It is built around the existing whiteboard artifact and the realtime operation fabric. The backend feature flag is `artifacts_whiteboard`.

## Home

The home surface helps you find and create boards:

*   Shows recent, pinned, and shared boards.
*   Provides templates for workshop, Kanban, planning, diagram, and blank canvas.
*   Supports board search and ownership filters.
*   Gates the new-board action on the `artifacts_whiteboard` capability.
*   Explains drawing, cursors, sharing, and read-only access during onboarding.

## Workspace

The workspace provides a full board route, not a modal:

*   Displays the board title, collaborators and presence, share controls, undo and redo, and connection state.
*   Provides canvas tools and board-specific navigation.
*   Shows explicit live, offline, and reconnecting status with snapshot and operation progress indicators.
*   Enforces a safe read-only mode when the user lacks `artifact.edit`.

The workspace reuses the core loading primitives `renderLoadingBlock`, `renderSpinner`, and skeleton helpers from `plexichat-client/src/js/ui/loading.js`. Scope loading to the board that is fetching, set `aria-busy="true"`, and announce status politely.

## Data and lifecycle

*   The whiteboard artifact remains the identity. Snapshot persistence and ordered operations must stay bounded and resumable.
*   Cursor events are ephemeral. Do not treat them as durable content.
*   Realtime collaboration uses the Plexichat gateway at `/gateway` in `plexichat/src/api/websocket/gateway.py:261`. PlexiBoard subscribes with artifact opcodes `60 ARTIFACT_SUBSCRIBE`, `61 ARTIFACT_UNSUBSCRIBE`, `62 ARTIFACT_OP`, and `63 ARTIFACT_SYNC` from `plexichat/src/api/websocket/opcodes.py:40`. The required intent is `20 ARTIFACTS` from `plexichat/src/core/events/types.py:120`.
*   Presence reads follow the same rule as the rest of the suite: `GET /users/{id}/presence` returns `404` when you are not the target user, a friend, or a member of a shared server. See `plexichat/src/api/routes/presence.py:379`.
*   Channels that host board discussions use `channel_type` from `plexichat/src/api/schemas/servers.py:87`, not `type`.

## Permissions and roles

Board access is gated by Plexichat server permissions. The server rejects wildcard `*` and `users.*` when you create or update a role and returns `400`. See `plexichat/src/api/routes/admin/roles.py:200`. Use the scopes in `plexichat/src/core/admin/permissions.py:42`.

## Compatibility

`window.openWhiteboard` and `window.createWhiteboard` continue to support embedded artifact flows from message attachments. Full boards use the app workspace route and the shared navigation context from `../shared/` and `registry/`.

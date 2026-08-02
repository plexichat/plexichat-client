# PlexiBoard

PlexiBoard is the visual collaboration app built around the existing
whiteboard artifact and realtime operation fabric.

## Home

- recent boards
- pinned and shared boards
- templates for workshop, kanban, planning, diagram, and blank canvas
- board search and ownership filters
- new board action gated by `artifacts_whiteboard`
- onboarding for drawing, cursors, sharing, and read-only access

## Workspace

- board title, presence, share controls, undo/redo, and connection state
- canvas tools and board-specific navigation
- explicit live/offline/reconnecting status
- snapshot and operation progress indicators
- safe read-only mode

## Data and lifecycle

The whiteboard artifact remains the identity. Snapshot persistence and ordered
operations must remain bounded and resumable. Cursor events are ephemeral and
must not be treated as durable content.

## Compatibility

`window.openWhiteboard` and `window.createWhiteboard` continue to support
embedded artifact flows. Full boards use the app workspace route.

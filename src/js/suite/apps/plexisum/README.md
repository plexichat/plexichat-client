# PlexiSum

PlexiSum is the collaborative spreadsheet and structured-data app. It combines spreadsheet workflows with PlexiChat sharing, permissions, comments, mentions, and conversation context, rather than reproducing a generic Excel clone.

## Overview

Use PlexiSum to create workbooks, edit sheets through a bounded viewport, collaborate with revision-tracked operations, and share with server-enforced permissions. Formula computation runs on the client for immediate feedback; the server remains the durable authority.

Key files:

- `workspace.js` — bounded-viewport workspace and edit pipeline
- `univer-renderer.js` — Univer adapter (the only renderer)
- `client-formulas.js` and `formula-engine/` — client-side evaluator (~248 functions) and `ClientFormulaRuntime`
- `column-store.js` — column-major index for range reads
- `shared/sum-realtime.js` — realtime fabric (gateway opcodes 64–67) with revision-poll fallback
- `shared/client-wal.js` — IndexedDB write-ahead log for offline durability

## Home view

The PlexiSum home shows:

- Recent workbooks
- Pinned workbooks
- Shared workbooks
- Templates — server-flagged templates that you instantiate as copies, or any workbook that you save as a template from the workspace
- CSV and XLSX import and export
- Large-workbook and indexing status
- A new-workbook action and a first-run onboarding empty state
- Search by workbook and sheet metadata (server-side title search, filtered through `shared/search.js`)

## Workspace view

The workspace provides:

- Workbook and sheet navigation
- A formula bar and formatting toolbar supplied by the Univer UI engine
- Collaborators, comments, mentions, share controls, revision, and connection state
- Frozen panes, filters, validation, conditional formatting, and snapshots
- Charts, pivot tables, and sparkline previews derived from the current selection
- A save-as-template toggle for the open workbook
- Explicit loading and partial-viewport states
- Read-only mode enforced at the workbook, sheet, and range levels
- A client write-ahead log in IndexedDB that replays idempotently on mount and reconnect
- A render-quality preference (pixel-ratio cap) from the PlexiSum settings

Permission and read-only state come from the server (`my_permissions.can_edit` and `read_only_ranges`). The workspace disables edit surfaces when you are view-only and forwards the read-only flag to the renderer (`workspace.js:475`).

## Architecture

PlexiSum separates three layers:

1.  **Artifact identity** — Owner, scope, ACL, title, current revision, capability, and links to the Sum workbook. This is the sharing and identity root.
2.  **Sum data layer** — Workbook, sheet, column, and row metadata; typed values; formulas; indexes; snapshots; operations; and query statistics.
3.  **UI engine adapter** — Selection, editing, rendering, menus, keyboard behavior, and visual theme behind a Facade API.

The UI engine must never be the authoritative persistence model.

## Formula engine

Formula computation is client-side. `ClientFormulaRuntime` in `client-formulas.js` evaluates formulas live on edit, on remote deltas, and on bulk load through the `formula-engine/` evaluator. It reads ranges through the column-major index in `column-store.js`.

The server keeps a bounded evaluator in `plexichat/src/core/suite/sum/formulas.py` that recomputes on viewport read. The server is the durable authority for other clients, reloads, and exports.

Univer's bundled formula engine does not run. The preset mounts with `notExecuteFormula`, and the adapter writes only computed values into the engine (`workspace.js:938`).

## Data layer

Use a logical dynamic schema over stable physical tables. Do not create a SQL table directly from an untrusted spreadsheet column name. A hybrid design can use typed sparse cells for irregular sheets and column segments for dense, large datasets, with managed indexes created from measured workloads.

SQLite/WASM is a suitable local cache and offline execution option (`sqlite-wasm.js`, `local-cache.js`, `local-drafts.js`). Keep the authoritative server repository abstract so that self-hosted SQLite and larger PostgreSQL deployments share the same domain contract.

## Large-workbook rule

Never download or render millions of cells. The workspace is a bounded-viewport grid:

- Request only the visible range plus a small lookahead window.
- Use server and local indexes with bounded response sizes (`MAX_VIEWPORT_CELLS` on the server).
- Fetch incrementally with overscan.

A fast database does not help if the browser materializes the whole workbook (`workspace.js:74`).

## Collaboration

Every durable operation requires an idempotent operation ID, base revision, server revision, actor, timestamp, and bounded payload. Use compressed range operations for large pastes, not one message per cell.

- Reconnect resumes from the last acknowledged revision.
- Snapshots compact the operation log.
- The IndexedDB WAL persists every queued operation before it is sent and removes it only after the server acknowledges it (`workspace.js:1136`).
- A 409 conflict triggers a single revision refetch and retry; a second conflict surfaces a banner that lets you reload the authoritative copy.

## Engine selection

**Decision (2026-08): Univer (Apache-2.0) is the only renderer.** The classic HTML grid was removed. If mounting throws, the workspace surfaces the error instead of swapping surfaces (`workspace.js:151`).

Keep Univer behind the Facade-API boundary in `univer-renderer.js`. The engine consumes bounded viewport data and emits range operations into the operation log. Fork only if the bounded data source cannot be expressed through the Facade API. If you fork, include Apache-2.0 attribution.

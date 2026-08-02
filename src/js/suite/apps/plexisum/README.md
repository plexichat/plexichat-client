# PlexiSum

PlexiSum is the collaborative spreadsheet and structured-data app. Its first
advantage is not being a generic Excel clone; it is combining spreadsheet
workflows with Plexichat sharing, permissions, comments, mentions, and
conversation context.

## Home

- recent workbooks
- pinned workbooks
- shared workbooks
- templates
- CSV import first, XLSX after the core model is stable
- large-workbook/indexing status
- new workbook action
- search by workbook/sheet metadata

## Workspace

- workbook/sheet navigation
- formula bar and formatting toolbar supplied by the selected UI engine
- collaborators, comments, mentions, share, revision, and connection state
- frozen panes, filters, validation, conditional formatting, and snapshots
- explicit loading and partial-viewport states
- safe read-only mode at workbook/sheet/range level

## Architecture

The artifact is the sharing and identity root, not the entire workbook:

1. Plexichat artifact identity: owner, scope, ACL, title, current revision,
   capability, and links to the Sum workbook.
2. Sum data layer: workbook/sheet/column/row metadata, typed values, formulas,
   indexes, snapshots, operations, and query statistics.
3. UI engine adapter: selection, editing, rendering, menus, keyboard behavior,
   and visual theme.

The UI engine must never be the authoritative persistence model.

## SQLite-inspired data layer

Use a logical dynamic schema over stable physical tables. Do not create a SQL
table directly from every untrusted spreadsheet column name. A hybrid design
can use typed sparse cells for irregular sheets and column segments for dense
large datasets, with managed indexes created from measured workloads.

SQLite/WASM is a strong local cache/offline execution option. The authoritative
server repository must remain abstract so self-hosted SQLite and larger
PostgreSQL deployments can share the same domain contract.

## Large-workbook rule

Never download or render millions of cells. Use viewport/range queries with
overscan, server/local indexes, bounded response sizes, and incremental fetch.
A fast database is insufficient if the browser materializes the whole workbook.

## Collaboration

Every durable operation needs an idempotent operation ID, base revision,
server revision, actor, timestamp, and bounded payload. Large pastes use
compressed range operations, not one message per cell. Reconnect resumes from
the last acknowledged revision; snapshots compact the operation log.

## Engine selection

**Decision (2026-08): Univer (Apache-2.0)** is the renderer adapter.
FortuneSheet (MIT) is the documented fallback; Luckysheet is excluded
(archived October 2025).

The UI engine remains replaceable behind the adapter. The renderer is never
the authoritative persistence model — it consumes bounded viewport data from
our SQLite-inspired data layer and emits range operations into the operation
log.

See `plexichat/docs/suite/06_SUM_RENDERER_SPIKE.md` for the full evaluation,
license obligations, adapter boundary, theming approach, and benchmark plan.
The fork boundary is explicit: extend Univer through its Facade API and
plugins; fork only if the bounded data source cannot be expressed, and comply
with Apache-2.0 attribution.

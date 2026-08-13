# PlexiSum

PlexiSum is the collaborative spreadsheet and structured-data app. Its first
advantage is not being a generic Excel clone; it is combining spreadsheet
workflows with Plexichat sharing, permissions, comments, mentions, and
conversation context.

## Home

- recent workbooks
- pinned workbooks
- shared workbooks
- templates (server-flagged; instantiate copies, or save any workbook as a
  template from the workspace)
- CSV and XLSX import/export
- large-workbook/indexing status
- new workbook action + first-run onboarding empty state
- search by workbook/sheet metadata (server-side title search)

## Workspace

- workbook/sheet navigation
- formula bar and formatting toolbar supplied by the Univer UI engine
- collaborators, comments, mentions, share, revision, and connection state
- frozen panes, filters, validation, conditional formatting, and snapshots
- charts, pivot tables, and sparkline previews from the current selection
- save-as-template toggle for the open workbook
- explicit loading and partial-viewport states
- safe read-only mode at workbook/sheet/range level
- client write-ahead log (IndexedDB) for offline edit durability, replayed
  idempotently on mount and reconnect
- render-quality preference (pixel-ratio cap) from the PlexiSum settings

## Architecture

The artifact is the sharing and identity root, not the entire workbook:

1. Plexichat artifact identity: owner, scope, ACL, title, current revision,
   capability, and links to the Sum workbook.
2. Sum data layer: workbook/sheet/column/row metadata, typed values, formulas,
   indexes, snapshots, operations, and query statistics.
3. UI engine adapter: selection, editing, rendering, menus, keyboard behavior,
   and visual theme.

The UI engine must never be the authoritative persistence model.

## Formula engine

Formula computation is client-side. The workspace's `ClientFormulaRuntime`
(`client-formulas.js`) evaluates formulas live on edit, remote delta, and
bulk load through the `formula-engine/` evaluator (~248 functions), reading
ranges through a column-major index (`column-store.js`). The server keeps its
own bounded evaluator (`plexichat/src/core/suite/sum/formulas.py`) that
recomputes on viewport read as the durable authority (other clients, reloads,
exports). Univer's bundled formula engine is not executed: the preset mounts
with `notExecuteFormula`, and the adapter only writes computed values into
the engine.

A head-to-head benchmark (`plexichat-client/scripts/bench-univer.mjs`, run
with the `scripts/shims` preload — see the file header) measures our engine
against Univer's main-thread engine on 100k-cell ranges; our engine wins on
the single-formula workloads it is built for.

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

**Decision (2026-08): Univer (Apache-2.0)** is the renderer adapter and the
ONLY renderer: the classic HTML grid was removed, and if mounting throws the
workspace surfaces the error instead of swapping surfaces.

The UI engine remains replaceable behind the adapter. The renderer is never
the authoritative persistence model — it consumes bounded viewport data from
our SQLite-inspired data layer and emits range operations into the operation
log.

The renderer adapter (see `univer-renderer.js`) keeps Univer behind a Facade-API
boundary: the engine is never the persistence authority, it consumes bounded
viewport data and emits range operations into the operation log, and
benchmarks are reproducible via `plexichat-client/scripts/bench-sum.cjs`.
Fork only if the bounded data source cannot be expressed through the Facade
API; comply with Apache-2.0 attribution if that ever happens.

## Benchmarks

Reproduce with `node scripts/bench-sum.cjs` (dev server, source modules) or
`BENCH_PREVIEW=1 node scripts/bench-sum.cjs` (production build served by
`vite preview`; the adapter-level metrics are skipped there because they
import source modules). Recorded 2026-08-10, headless Chromium, SwiftShader:

| Metric | Original | Current (dev) | Current (prod build) |
| --- | --- | --- | --- |
| Workspace mount -> interactive (p50) | 1514 ms | 981 ms | 720 ms |
| Large remote delta (1k cells) | 223.5 ms | 16.8 ms | n/a (source import) |
| Scroll fps (100k cells) | 50 fps | 52.7 fps | n/a (source import) |

Headless SwiftShader numbers are lower bounds for real-device runs; record
the printed environment with every run. The remote-delta batching (one
`setValues` command per delta instead of one per cell) is the 13x win on the
1k-cell case.

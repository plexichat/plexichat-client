/**
 * PlexiSum workspace — a bounded-viewport spreadsheet grid.
 *
 * The renderer never materializes the full workbook. It requests only the
 * visible range plus a small lookahead window, captures edits as idempotent
 * range operations, and keeps the server revision as the source of truth.
 * The workspace renders through the Univer spreadsheet engine (the only
 * renderer): it seeds bounded viewports into the engine and keeps the server
 * revision as the source of truth for every operation and permission.
 */

import { ClientFormulaRuntime } from './client-formulas.js';
import { SumRealtime } from '../../shared/sum-realtime.js';
import { isEditableTarget } from '../../../app/shortcut-guard.js';
import '../../../../css/features/suite-workspace-fixes.css';
import { createWorkspaceSurface } from './workspace/surface.js';
import { installEditing } from './workspace/editing.js';
import { installGrid } from './workspace/grid.js';
import { installPanels } from './workspace/panels.js';
import { installRealtime } from './workspace/realtime.js';
import { installIo } from './workspace/io.js';
import { DEFAULT_ROWS, DEFAULT_COLUMNS } from './workspace/helpers.js';

// Univer is the ONLY spreadsheet renderer (decision 2026-08: the classic
// HTML-grid renderer was removed so the engine and the workspace share one
// surface, one operation contract, and one feature set). There is no renderer
// toggle and no persisted renderer preference.

/**
 * @param {HTMLElement} container
 * @param {Object} workbook - resolved workbook from getSumWorkbook()
 * @param {Object} options
 * @param {Function} [options.onBack] - navigate back to the Sum home
 */
export function mountSumWorkspace(container, workbook, { onBack } = {}) {
    if (!container || !workbook) return;

    // Single live cell map shared by the workspace state and the client-side
    // formula runtime, so formulas always resolve against the current grid.
    const liveCells = new Map();

    const state = {
        // Keep the snowflake as a string: Number() would round a 64-bit id.
        workbookId: String(workbook.id),
        title: workbook.title || 'Untitled workbook',
        pinned: workbook.pinned === true,
        isTemplate: workbook.is_template === true,
        revision: Number(workbook.current_revision) || 0,
        sheets: Array.isArray(workbook.sheets) ? workbook.sheets : [],
        activeSheetId: Array.isArray(workbook.sheets) && workbook.sheets.length ? workbook.sheets[0].id : null,
        cells: liveCells, // key: numeric (row * 16384 + column) -> cell object
        rowCount: DEFAULT_ROWS,
        columnCount: DEFAULT_COLUMNS,
        serverRowCount: DEFAULT_ROWS,
        serverColumnCount: DEFAULT_COLUMNS,
        hasMore: false,
        selectedRow: 0,
        selectedColumn: 0,
        // Full selection bounds (start..end inclusive), used by the Sort
        // toolbar action. Falls back to the anchor cell when Univer reports
        // a single-cell selection.
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        busy: false,
        viewportSeq: 0,
        snapshots: [],
        grants: [],
        ranges: [],
        freeze: { freeze_rows: 0, freeze_columns: 0 },
        validations: [],
        conditionalFormats: [],
        filters: [],
        hiddenRows: new Set(),
        conditionalStyleCache: new Map(),
        presence: [],
        presenceTimer: null,
        syncTimer: null,
        syncPolling: false,
        liveHandler: null,
        disposed: false,
        error: null,
        // Permission metadata (server-authoritative; never client-claimed).
        // The workbook response nests the viewer's effective access under
        // ``my_permissions``; the viewport response exposes it at the top
        // level, and loadViewport() refreshes both from there.
        // FAIL CLOSED: an absent projection must render read-only, not
        // editable. `!== false` treated a missing/failed projection as a full
        // edit grant; every sibling gate in the client uses `=== true`
        // (artifact workspaces, resolveArtifactCanDelete). loadViewport()
        // replaces this with the viewport's own can_edit when it lands.
        canEdit: workbook.my_permissions?.can_edit === true,
        readOnlyRanges: Array.isArray(workbook.my_permissions?.read_only_ranges)
            ? workbook.my_permissions.read_only_ranges
            : [],
        // Renderer + edit pipeline (Univer only).
        undoStack: [],
        redoStack: [],
        pendingOps: [],
        pendingTimer: null,
        pendingFlushing: false,
        univerHandle: null,
        univerMounting: false,
        scrollObserver: null,
        lastRemoteRevision: 0,
        formatRulesPanel: null,
        validationPanel: null,
        commentsPanel: null,
        filterPanel: null,
        // Client-side formula runtime: formulas are evaluated locally for
        // instant feedback (the server still persists the formula text and
        // remains the source of truth for the stored value).
        formulaRuntime: new ClientFormulaRuntime(liveCells),
        // Dynamic formatting: content-aware display + auto-fit suggestions.
        dynamicFormatting: true,
    };

    const api = {};
    const surface = createWorkspaceSurface(container, { onBack, state, api });
    const { root, toolbar, title, revision, pinBtn, templateBtn, undoBtn, redoBtn, readOnlyBanner, formatBar, boldBtn, italicBtn, underlineBtn, fontSize, textColor, fillColor, alignLeft, alignCenter, alignRight, stylePreset, formulaBar, address, fx, input, columnHeaders, gridHost, statusBar, sheetTabs, csvExport, csvImport, downloadBtn, uploadBtn, settingsBtn } = surface;
    Object.assign(api, surface);

    const gridHostEl = gridHost;
    const statusEl = statusBar;

    const gridLoading = document.createElement('div');
    gridLoading.className = 'plexisum-grid-loading';
    gridLoading.setAttribute('aria-hidden', 'true');
    gridLoading.style.display = 'none';
    gridHostEl.appendChild(gridLoading);

    // ── conflict surfacing ────────────────────────────────────────────────
    // A write conflict (a 409 that survived the single revision retry) is a
    // real collision with another editor: the optimistic grid was reverted.
    // Surface it as a persistent banner offering to reload the authoritative
    // server copy — the live-workspace counterpart of the local viewer's
    // merge-conflict banner.

    // ── permission-aware editing ───────────────────────────────────────────

    // ── optimistic edit pipeline (local echo + debounced flush) ─────────────

    // Client-side write-ahead log: every queued op is persisted to IndexedDB
    // before it is sent, and removed only once the server acks it. Survives
    // page reloads; replayWorkbookWal() re-applies the survivors idempotently.

    // ── undo / redo (server-backed in both renderers) ──────────────────────

    // ── Univer renderer mount (the only renderer) ──────────────────────────

    // ── conditional formatting rules panel ──────────────────────────────────

    // ── freeze panes ─────────────────────────────────────────────────────────

    // ── sort selected range ──────────────────────────────────────────────────

    // ── dynamic formatting: auto-fit columns to content ────────────────────

    // ── data validation panel ───────────────────────────────────────────────

    // ── cell comments panel ─────────────────────────────────────────────────

    // ── sheet tab context menu (rename / delete) ────────────────────────────

    // ── column filter panel ─────────────────────────────────────────────────

    // ── viewport growth (Univer surface) ────────────────────────────────────

    // ── charts / pivot / sparklines ────────────────────────────────────────

    // ── Data hub: what-if analysis, named ranges, print ────────────────────

    // Mutable state shared by every phase module.
    const live = {
        conflictBanner: null,
        wal: null,
    };

    // Composition root: the phase modules receive this context instead of
    // closing over the mount scope, so each phase lives in its own file.
    const ctx = {
        container,
        workbook,
        onBack,
        liveCells,
        state,
        root,
        toolbar,
        title,
        revision,
        pinBtn,
        templateBtn,
        undoBtn,
        redoBtn,
        readOnlyBanner,
        formatBar,
        formulaBar,
        address,
        fx,
        input,
        columnHeaders,
        gridHost,
        statusBar,
        sheetTabs,
        gridHostEl,
        statusEl,
        gridLoading,
        boldBtn,
        italicBtn,
        underlineBtn,
        fontSize,
        textColor,
        fillColor,
        alignLeft,
        alignCenter,
        alignRight,
        stylePreset,
        csvExport,
        csvImport,
        downloadBtn,
        uploadBtn,
        settingsBtn,
        live,
        api,
    };
    installEditing(ctx);
    installGrid(ctx);
    installPanels(ctx);
    installRealtime(ctx);
    installIo(ctx);
    api.updateRevisionLabel();
    api.updatePinButton();
    api.updateTemplateButton();
    api.renderSheetTabs();
    api.renderColumnHeaderStrip();
    api.updatePermissionUi();
    api.updateUndoRedoButtons();
    // Start the lazy Univer chunk load NOW so the engine boot overlaps the
    // first viewport fetch instead of serializing behind it: loadViewport()
    // awaits getSumViewport(), while the chunk loads in parallel. mountUniver()
    // awaits the same cached module promise, so by the time the viewport
    // arrives the module graph is (usually) already warm.
    void import('./univer-renderer.js')
        .then((mod) => mod.preloadUniverRenderer?.())
        .catch(() => {
            // Best-effort preload; mountUniver's own try/catch handles a
            // real load failure.
        });
    // Attach the real-time fabric BEFORE the async boot work. The gateway can
    // deliver a collaborator SUM_OP at any moment after the workbook is
    // fetched, and handleGatewayOp only fans frames out to subscriptions that
    // exist at delivery time — subscribing after loadViewport()/WAL replay
    // would silently drop any delta that lands in that window (the root cause
    // of the remote-delta flake: the delta was injected before the
    // subscription registered). applyRemoteOp already tolerates an unmounted
    // renderer by falling back to a full viewport reload, so registering
    // up-front is safe.
    api.startRealtimeSync();
    // Boot sequence: seed the viewport, then replay any offline edits that
    // survived in the client WAL (page-reload durability). Replay is
    // idempotent by operation_id and rebases on conflict.
    void (async () => {
        await api.loadViewport();
        if (state.disposed) return;
        // Load named ranges so formulas that reference them evaluate against
        // the current definitions (and recompute the grid with them applied).
        try {
            await api.refreshNamedRanges();
        } catch (error) {
            console.warn('[PlexiSum] named-range load failed:', error);
        }
        const before = state.revision;
        let replayed = before;
        try {
            replayed = await SumRealtime.replayWorkbookWal(
                state.workbookId,
                state.revision,
            );
        } catch (error) {
            // Offline durability is best-effort: if IndexedDB is unavailable
            // (e.g. private browsing), continue with the live grid instead of
            // blocking the real-time fabric.
            console.warn('[PlexiSum] WAL replay failed:', error);
        }
        state.revision = Number(replayed) || state.revision;
        if (Number(replayed) > before) {
            await api.loadViewport();
        }
    })();
    // Undo/redo is server-backed in both renderers (the same operation
    // pipeline persists the inverse). The capture phase pre-empts Univer's
    // own Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y shortcuts so its native undo stack
    // (fed only by its local history) can never diverge from the server.
    const keydownHandler = (event) => {
        if (state.disposed) return;
        if (!root.contains(event.target) && event.target !== document.body) return;
        // A text field owns Ctrl+Z / Ctrl+Y: undo the text being typed, not the
        // workbook operation. This capture listener used to pre-empt the
        // formula bar, the name box and every dialog input inside the root.
        if (isEditableTarget(event.target)) return;
        const key = event.key.toLowerCase();
        const mod = event.ctrlKey || event.metaKey;
        if (!mod || (key !== 'z' && key !== 'y')) return;
        const redo = (key === 'y') || (key === 'z' && event.shiftKey);
        event.preventDefault();
        event.stopPropagation();
        if (redo) void api.redoLastEdit();
        else void api.undoLastEdit();
    };
    state.keydownHandler = keydownHandler;
    document.addEventListener('keydown', keydownHandler, true);

    // Clean up timers and live listeners if the workspace is replaced/removed.
    const cleanupObserver = new MutationObserver(() => {
        if (!document.contains(root)) {
            api.stopRealtimeSync();
            cleanupObserver.disconnect();
        }
    });
    cleanupObserver.observe(document.body, { childList: true, subtree: true });
}

export { DEFAULT_ROWS, DEFAULT_COLUMNS, MAX_ROWS, MAX_COLUMNS, parseCellAddress, formatDisplay, displayValue, classifyValue, createIcon, newOperationId } from './workspace/helpers.js';

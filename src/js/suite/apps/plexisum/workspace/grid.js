/**
 * The Univer surface and everything that feeds it: viewport loading, the busy /
 * status indicators, column headers, sheet tabs, conditional formatting and the
 * local formula evaluation used for optimistic display.
 */

import { FILTER_OPERATORS, MAX_COLUMNS, MAX_ROWS, buildFillSeries, cellAddress, clampIndex, classifyValue, computeVisibleWindow, columnLabel, createIcon, formatDisplay, newOperationId, parseCellAddress } from './helpers.js';
import {
    createSumSheet,
    renameSumSheet,
    deleteSumValidation,
    listSumFeatures,
    getSumViewport,
    setSumFreeze,
    setSumValidation,
} from '../../../../api/sum.js';
import { renderConflictBanner } from '../workspace-conflict.js';
import { namedRangesFromFeatures } from '../presets.js';
import { readStorage, writeStorage, removeStorage } from '../../../../storage.js';
import { resizeSizeFromKey, labelResizeGrip } from './resize-keyboard.js';
import { nextSheetColorIndex, sheetColorKeyActivates, labelSheetColorDot } from './sheet-color-keyboard.js';
import { fillKeyActivates, fillTargetBelow, labelFillHandle } from './fill-keyboard.js';
import { sheetTabTabIndex, applySheetTabTabindex } from './sheet-tab-roving-tabindex.js';

export function installGrid(ctx) {
        const { state, root, revision, formulaBar, columnHeaders, sheetTabs, gridHostEl, statusEl, gridLoading, api, live } = ctx;

    // Per-column/row sizes from drag-resize, persisted for the session.
    state.columnWidths = state.columnWidths instanceof Map ? state.columnWidths : new Map();
    state.rowHeights = state.rowHeights instanceof Map ? state.rowHeights : new Map();

    loadSheetPrefs();

    // Render caches: loadViewport() runs after presence/remote deltas too, and
    // rebuilding the column strip or sheet tabs on every pass is wasted DOM work.
    let columnHeaderKey = null;
    let sheetTabsKey = null;

    // Sheet-tab reordering (drop and Alt+Arrow) used to report only a generic
    // "Sheet order updated" status, so screen-reader users could not tell which
    // sheet moved or where it landed. Mirror the PlexiScript file-tab and
    // launcher announcers: one polite region reused across re-renders, with
    // identical consecutive messages suppressed so both move paths stay quiet
    // when they report the same result.
    const sheetReorderLive = typeof document !== 'undefined' ? document.createElement('div') : null;
    if (sheetReorderLive) {
        sheetReorderLive.className = 'suite-sr-only plexisum-sheet-tab-announcer';
        sheetReorderLive.setAttribute('role', 'status');
        sheetReorderLive.setAttribute('aria-live', 'polite');
        sheetReorderLive.setAttribute('aria-atomic', 'true');
    }
    let lastSheetReorderAnnouncement = '';
    function announceSheetReorder(message) {
        if (!sheetReorderLive || message === lastSheetReorderAnnouncement) return;
        lastSheetReorderAnnouncement = message;
        sheetReorderLive.textContent = message;
    }

    function setBusy(busy, message) {
        state.busy = busy;
        gridHostEl.setAttribute('aria-busy', String(busy));
        statusEl.classList.toggle('is-busy', busy);
        if (busy) {
            // Re-attach the spinner element if a renderer swap cleared the
            // host; the busy overlay must keep working over the Univer canvas.
            if (!gridHostEl.contains(gridLoading)) gridHostEl.appendChild(gridLoading);
            gridLoading.innerHTML = window.renderSpinner('md', 'sweep');
            gridLoading.style.display = 'flex';
        } else {
            gridLoading.style.display = 'none';
            gridLoading.innerHTML = '';
        }
        if (busy && message) api.setStatus(message);
    }

    function setStatus(message, tone) {
        // loadViewport() re-runs after presence/sync/remote deltas and paints
        // the same "Loaded N cells at revision R" message when the viewport is
        // unchanged. The strip is a pure function of the message and tone, so
        // skip teardown/rebuild when both are unchanged and the node is still
        // mounted. The key lives on the element so a rebuilt surface cannot
        // reuse it; childElementCount forces a rebuild after an external clear.
        const statusRenderKey = JSON.stringify([String(message ?? ''), String(tone ?? '')]);
        if (statusEl._statusRenderKey === statusRenderKey && statusEl.childElementCount > 0) return;
        statusEl._statusRenderKey = statusRenderKey;
        statusEl.innerHTML = '';
        statusEl.classList.remove('is-error', 'is-warning', 'is-success');
        if (tone) statusEl.classList.add(`is-${tone}`);
        const text = document.createElement('span');
        text.textContent = message;
        statusEl.appendChild(text);
    }

    function updateRevisionLabel() {
        const text = `Rev ${state.revision}`;
        const label = `Revision ${state.revision}`;
        // loadViewport() runs after presence/sync/remote deltas and repaints
        // this toolbar revision strip even when the watermark has not moved.
        // The strip is a pure function of state.revision, so skip both writes
        // when an identical repaint finds the live node still painted. The key
        // lives on the element so a rebuilt toolbar cannot reuse it; cleared
        // text or a cleared label forces a full repaint.
        const signature = JSON.stringify([text, label]);
        if (revision._revisionStripKey === signature
            && revision.textContent === text
            && revision.getAttribute('aria-label') === label) return;
        revision._revisionStripKey = signature;
        revision.textContent = text;
        revision.setAttribute('aria-label', label);
    }

    function surfaceConflict(message) {
        if (!live.conflictBanner) {
            live.conflictBanner = renderConflictBanner({
                message,
                onReload: () => {
                    api.dismissConflict();
                    void api.loadViewport();
                },
                onDismiss: api.dismissConflict,
            });
            root.insertBefore(live.conflictBanner, formulaBar);
        } else {
            const copy = live.conflictBanner.querySelector('.plexisum-conflict-copy');
            if (copy) copy.textContent = message;
        }
        live.conflictBanner.classList.add('is-open');
    }

    function dismissConflict() {
        if (live.conflictBanner) live.conflictBanner.classList.remove('is-open');
    }

    async function growGrid(rowsDelta, columnsDelta) {
        const fitted = api.fitBounds(
            state.rowCount + rowsDelta,
            state.columnCount + columnsDelta,
        );
        if (fitted.rows === state.rowCount && fitted.columns === state.columnCount) {
            window.showToast('Grid is at its render limit; export or narrow the view', 'warning');
            return;
        }
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        await api.loadViewport();
    }

    async function loadViewport() {
        if (!state.activeSheetId) return;
        const seq = ++state.viewportSeq;
        api.setBusy(true, 'Loading viewport...');
        const result = await getSumViewport(state.workbookId, state.activeSheetId, {
            rowStart: 0,
            rowEnd: Math.min(state.rowCount, MAX_ROWS),
            columnStart: 0,
            columnEnd: Math.min(state.columnCount, MAX_COLUMNS),
            // Active filter criteria are applied server-side; the response
            // reports the matching hidden_rows for the engine to fold in.
            filters: state.filters,
        });
        if (seq !== state.viewportSeq) return;
        api.setBusy(false);
        if (result?.error) {
            state.error = result.error.message || 'Viewport unavailable';
            api.setStatus(state.error, 'error');
            window.showToast(`Could not load viewport: ${state.error}`, 'error');
            return;
        }
        // A relayed delta may have advanced the revision watermark while this
        // read was in flight (viewport fetches are not transactional). Never
        // regress below a frame we already applied — otherwise an in-flight
        // read of an older revision would clobber a freshly merged delta.
        state.revision = Math.max(
            Number(result.revision) || 0,
            state.revision,
            state.lastRemoteRevision,
        );
        state.hasMore = Boolean(result.has_more);
        state.serverRowCount = Math.max(1, Number(result.row_count) || 1);
        state.serverColumnCount = Math.max(1, Number(result.column_count) || 1);
        // The viewport echoes the active filter criteria; adopt the
        // server-normalized list so the engine and UI stay in lockstep.
        state.filters = Array.isArray(result.filters) ? result.filters : state.filters;
        // Sheet feature metadata rides along with the viewport payload: freeze
        // panes, validation rules, conditional formats, and comment markers.
        state.freeze = result.freeze || { freeze_rows: 0, freeze_columns: 0 };
        state.validations = Array.isArray(result.validations) ? result.validations : [];
        state.conditionalFormats = Array.isArray(result.conditional_formats)
            ? result.conditional_formats
            : [];
        state.hiddenRows = new Set(
            Array.isArray(result.hidden_rows) ? result.hidden_rows.map(Number) : [],
        );
        // Server-authoritative permission metadata rides on the viewport too,
        // so a grant change takes effect without a full workbook reload.
        if (typeof result.can_edit === 'boolean') state.canEdit = result.can_edit;
        if (Array.isArray(result.read_only_ranges)) state.readOnlyRanges = result.read_only_ranges;
        api.updatePermissionUi();
        // Auto-grow the visible grid toward the server-reported extent so
        // data beyond the initial window is reachable without manual
        // load-more; larger sheets keep the load-more buttons.
        const fitted = api.fitBounds(
            Math.max(state.rowCount, Math.min(state.serverRowCount, 120)),
            Math.max(state.columnCount, Math.min(state.serverColumnCount, 26)),
        );
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        api.renderColumnHeaderStrip();
        state.cells.clear();
        const cells = Array.isArray(result.cells) ? result.cells : [];
        for (const cell of cells) {
            const row = Number(cell.row);
            const column = Number(cell.column);
            if (row >= state.rowCount || column >= state.columnCount) continue;
            state.cells.set(api.cellKey(row, column), {
                value_type: cell.value_type || 'blank',
                value: cell.value,
                formula: cell.formula || null,
                computed: cell.computed,
                style: cell.style || null,
                revision: Number(cell.revision) || 0,
            });
        }
        // Client-side formula evaluation: index all formula cells and compute
        // their values locally so the grid renders results instantly. The
        // server-computed values (when present) are kept, but client
        // evaluation guarantees a result even when the server payload omits
        // them (e.g. fast offline or optimistic paths).
        state.formulaRuntime.indexFormulas();
        const computed = state.formulaRuntime.recomputeAll();
        for (const [key, value] of computed) {
            const cell = state.cells.get(key);
            if (cell && (cell.computed === undefined || cell.computed === null)) {
                cell.computed = value;
            }
        }
        api.applyConditionalFormats();
        api.updateRevisionLabel();
        api.setStatus(`Loaded ${cells.length} cell${cells.length === 1 ? '' : 's'} at revision ${state.revision}`);
        if (state.univerHandle) {
            state.univerHandle.setViewport(result);
        }
        api.renderLoadMore();
        api.selectCell(state.selectedRow, state.selectedColumn);
        // Auto-mount Univer after the first viewport seeds data so the engine
        // has something to display; the renderer is the only grid surface.
        if (!state.univerHandle && !state.univerMounting) {
            void api.mountUniver();
        }
    }

    // The server caps a viewport read at MAX_VIEWPORT_CELLS (5000). Keep the
    // rendered grid comfortably inside that bound so a single load request
    // always succeeds, preferring a taller-than-wide fit for typical tables.
    function fitBounds(rows, columns) {
        let r = Math.max(1, Math.min(rows, MAX_ROWS));
        let c = Math.max(1, Math.min(columns, MAX_COLUMNS));
        if (r * c > 4800) {
            if (r >= c) r = Math.max(1, Math.floor(4800 / c));
            else c = Math.max(1, Math.floor(4800 / r));
        }
    return { rows: r, columns: c };
}

function renderColumnHeaderStrip() {
    const filteredKey = (Array.isArray(state.filters) ? state.filters : [])
        .map((f) => Number(f.column))
        .join(',');
    const key = `${state.columnCount}|${filteredKey}`;
    if (key === columnHeaderKey) return;
    columnHeaderKey = key;
    renderRowHeaderStrip();
    columnHeaders.innerHTML = '';
    const filteredColumns = new Set(
        (Array.isArray(state.filters) ? state.filters : []).map((f) => Number(f.column)),
    );
    // Cap at a sane number of columns; the strip is a quick filter affordance,
    // not a full column navigator (the grid itself scrolls columns).
    const count = Math.max(1, Math.min(state.columnCount, 52));
    for (let col = 0; col < count; col += 1) {
        const isFiltered = filteredColumns.has(col);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'plexisum-col-header';
        // Keep the native button role: the strip is a filter affordance, not a
        // table header row. role="columnheader" both overrode the button role
        // and required a row/grid parent this standalone strip does not have.
        if (isFiltered) btn.classList.add('is-filtered');
        btn.title = isFiltered
            ? `Column ${columnLabel(col)} has an active filter`
            : `Filter column ${columnLabel(col)}`;
        btn.setAttribute('aria-label', btn.title);
        const label = document.createElement('span');
        label.className = 'plexisum-col-header-label';
        label.textContent = columnLabel(col);
        const icon = document.createElement('i');
        icon.className = `ph ph-${isFiltered ? 'funnel-simple-fill' : 'funnel'} plexisum-col-header-icon`;
        icon.setAttribute('aria-hidden', 'true');
        btn.append(label, icon);
        const grip = document.createElement('span');
        grip.className = 'plexisum-col-resize-grip';
        grip.setAttribute('role', 'separator');
        grip.setAttribute('aria-label', `Resize column ${columnLabel(col)}`);
        grip.dataset.resizeIndex = String(col);
        labelResizeGrip(grip, {
            min: MIN_COLUMN_WIDTH,
            max: MAX_COLUMN_WIDTH,
            value: state.columnWidths.get(col) ?? GRID_COLUMN_WIDTH,
            label: `Resize column ${columnLabel(col)}`,
            orientation: 'vertical',
        });
        grip.addEventListener('mousedown', (event) => {
            event.stopPropagation();
            beginColumnResize(event, col);
        });
        // Keyboard parity: arrow keys/Home/End write the same width state and
        // engine size as the drag path, through the same shared writer.
        grip.addEventListener('keydown', (event) => {
            const current = state.columnWidths.get(col) ?? GRID_COLUMN_WIDTH;
            const next = resizeSizeFromKey(event.key, current, MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH);
            if (next === null) return;
            event.preventDefault();
            event.stopPropagation();
            applyColumnWidth(col, next);
            grip.setAttribute('aria-valuenow', String(next));
            api.setStatus(`Column ${columnLabel(col)} resized`, 'success');
        });
        btn.appendChild(grip);
        btn.addEventListener('click', () => void api.openFilterPanel(col));
        columnHeaders.appendChild(btn);
    }
}

// ── Sheet tabs: drag reorder, inline rename and colour coding ─────────────
const SHEET_COLORS = ['#6c5ce7', '#e17055', '#00b894', '#0984e3', '#fdcb6e', '#d63031', '#00cec9'];
let sheetDragIndex = -1;

function sheetPrefsKey() {
    return `plexisum.sheetPrefs.${state.workbookId}`;
}

function loadSheetPrefs() {
    let prefs = null;
    try {
        prefs = JSON.parse(readStorage(sheetPrefsKey(), 'null') || 'null');
    } catch {
        // Keep the null default when the stored preferences are corrupt.
    }
    state.sheetColors = new Map(
        prefs && prefs.colors && typeof prefs.colors === 'object'
            ? Object.entries(prefs.colors).map(([id, index]) => [id, Number(index)])
            : [],
    );
    if (prefs && Array.isArray(prefs.order)) {
        const byId = new Map(state.sheets.map((sheet) => [String(sheet.id), sheet]));
        const ordered = prefs.order.map((id) => byId.get(String(id))).filter(Boolean);
        const seen = new Set(ordered);
        for (const sheet of state.sheets) if (!seen.has(sheet)) ordered.push(sheet);
        state.sheets = ordered;
    }
    // Hidden sheets stay in the workbook but collapse to a muted tab so they
    // can be restored. Persist the flag the same way as order and colour.
    if (prefs && Array.isArray(prefs.hidden)) {
        const hidden = new Set(prefs.hidden.map(String));
        for (const sheet of state.sheets) {
            if (hidden.has(String(sheet.id))) sheet.hidden = true;
        }
    }
}

function saveSheetPrefs() {
    writeStorage(sheetPrefsKey(), JSON.stringify({
        order: state.sheets.map((sheet) => String(sheet.id)),
        colors: Object.fromEntries(state.sheetColors || new Map()),
        hidden: state.sheets.filter((sheet) => sheet.hidden).map((sheet) => String(sheet.id)),
    }));
}

function sheetColor(sheet) {
    const index = state.sheetColors?.get(String(sheet.id));
    return Number.isInteger(index) ? SHEET_COLORS[index % SHEET_COLORS.length] : null;
}

function cycleSheetColor(sheet) {
    const id = String(sheet.id);
    const current = state.sheetColors?.get(id);
    const next = nextSheetColorIndex(current, SHEET_COLORS.length);
    state.sheetColors.set(id, next);
    saveSheetPrefs();
    api.renderSheetTabs();
    api.setStatus(`Changed colour of sheet ${sheet.name || 'Sheet'}`, 'success');
    return SHEET_COLORS[next];
}

function reorderSheet(from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to)
        || from === to || from < 0 || to < 0
        || from >= state.sheets.length || to >= state.sheets.length) return false;
    const forward = to > from;
    const [moved] = state.sheets.splice(from, 1);
    state.sheets.splice(to, 0, moved);
    state.activeSheetId = moved.id;
    saveSheetPrefs();
    api.renderSheetTabs();
    // Derive the destination from the resulting order so the spoken text
    // matches what the user sees for both the drop and Alt+Arrow paths.
    const neighbour = state.sheets[forward ? to - 1 : to + 1];
    const neighbourName = neighbour ? (neighbour.name || neighbour.id) : ('position ' + (to + 1));
    announceSheetReorder('Moved ' + (moved.name || moved.id) + ' ' + (forward ? 'after' : 'before') + ' ' + neighbourName);
    api.setStatus('Sheet order updated', 'success');
    return true;
}

function cloneCellMap(source) {
    const clone = new Map();
    if (source) for (const [key, cell] of source) clone.set(key, { ...cell });
    return clone;
}

function duplicatedSheetName(base) {
    const root = String(base || 'Sheet').replace(/ \(copy(?: \d+)?\)$/, '');
    const names = new Set(state.sheets.map((sheet) => String(sheet.name)));
    let name = `${root} (copy)`;
    let n = 2;
    while (names.has(name)) { name = `${root} (copy ${n})`; n += 1; }
    return name;
}

/**
 * Clone a sheet's metadata and its in-memory cell snapshot into a new tab next
 * to the source. The grid has no server-side duplicate endpoint, so this is a
 * local operation persisted through the sheet preferences (order/colours).
 */
function duplicateSheet(sheet) {
    if (!sheet) return null;
    if (state.canEdit === false) {
        window.showToast('This workbook is view-only', 'warning');
        return null;
    }
    const sourceId = String(sheet.id);
    const sourceIsActive = sourceId === String(state.activeSheetId);
    state.sheetCells = state.sheetCells instanceof Map ? state.sheetCells : new Map();
    const sourceCells = sourceIsActive ? cloneCellMap(state.cells) : cloneCellMap(state.sheetCells.get(sourceId));
    if (sourceIsActive) state.sheetCells.set(sourceId, cloneCellMap(sourceCells));

    const usedIds = new Set(state.sheets.map((s) => String(s.id)));
    let id = `${sourceId}-copy`;
    let n = 2;
    while (usedIds.has(id)) { id = `${sourceId}-copy-${n}`; n += 1; }
    const name = duplicatedSheetName(sheet.name);
    const copy = { ...sheet, id, name, hidden: false };
    const index = state.sheets.findIndex((s) => String(s.id) === sourceId);
    state.sheets.splice(index < 0 ? state.sheets.length : index + 1, 0, copy);
    state.sheetCells.set(id, cloneCellMap(sourceCells));
    saveSheetPrefs();
    // Land on the copy, painting its snapshot until a viewport read lands.
    state.activeSheetId = id;
    state.cells.clear();
    for (const [key, cell] of sourceCells) state.cells.set(key, cell);
    api.renderSheetTabs();
    if (typeof api.loadViewport === 'function') void api.loadViewport();
    api.setStatus(`Duplicated sheet as ${name}`, 'success');
    return copy;
}

function setSheetHidden(sheet, hidden) {
    if (!sheet) return null;
    if (state.canEdit === false) {
        window.showToast('This workbook is view-only', 'warning');
        return null;
    }
    sheet.hidden = Boolean(hidden);
    if (sheet.hidden && String(state.activeSheetId) === String(sheet.id)) {
        const next = state.sheets.find((candidate) => !candidate.hidden);
        state.activeSheetId = next ? next.id : null;
        if (state.activeSheetId && typeof api.loadViewport === 'function') void api.loadViewport();
    }
    saveSheetPrefs();
    api.renderSheetTabs();
    api.setStatus(`${sheet.hidden ? 'Hid' : 'Showed'} sheet ${sheet.name || 'Sheet'}`, 'success');
    return sheet;
}

function hideSheet(sheet) { return setSheetHidden(sheet, true); }
function unhideSheet(sheet) { return setSheetHidden(sheet, false); }
function toggleSheetHidden(sheet) { return setSheetHidden(sheet, !(sheet && sheet.hidden)); }

function openSheetActionsMenu(event, sheet) {
    if (typeof api.openContextMenu !== 'function' || state.canEdit === false) return;
    const rect = event?.target?.getBoundingClientRect?.();
    const menuEvent = {
        clientX: Number.isFinite(event?.clientX) ? event.clientX : (rect?.left ?? 8),
        clientY: Number.isFinite(event?.clientY) ? event.clientY : (rect?.bottom ?? 8),
    };
    api.openContextMenu(menuEvent, [
        { label: 'Duplicate sheet', shortcut: 'Ctrl+Shift+D', action: () => void duplicateSheet(sheet) },
        {
            label: sheet.hidden ? 'Show sheet' : 'Hide sheet',
            shortcut: 'Ctrl+Shift+H',
            action: () => void toggleSheetHidden(sheet),
        },
    ]);
}

function beginSheetRename(event, sheet, label) {
    event.stopPropagation();
    event.preventDefault();
    const editor = document.createElement('input');
    editor.type = 'text';
    editor.className = 'plexisum-sheet-rename';
    editor.value = sheet.name || 'Sheet';
    editor.setAttribute('aria-label', 'Rename sheet');
    label.replaceWith(editor);
    if (typeof editor.focus === 'function') editor.focus();
    if (typeof editor.select === 'function') editor.select();
    let done = false;
    const finish = async (commit) => {
        if (done) return;
        done = true;
        const name = String(editor.value || '').trim();
        if (!commit || !name || name === sheet.name) {
            api.renderSheetTabs();
            return;
        }
        const previous = sheet.name;
        sheet.name = name;
        api.renderSheetTabs();
        try {
            const rename = typeof api.renameSheet === 'function' ? api.renameSheet : renameSumSheet;
            const result = await rename(state.workbookId, sheet.id, name);
            if (result?.error) throw new Error(result.error.message || 'request failed');
            api.setStatus(`Renamed sheet to ${name}`, 'success');
        } catch (error) {
            sheet.name = previous;
            api.renderSheetTabs();
            window.showToast(`Could not rename sheet: ${error?.message || 'request failed'}`, 'error');
        }
    };
    editor.addEventListener('keydown', (keyEvent) => {
        if (keyEvent.key === 'Enter') { keyEvent.preventDefault(); void finish(true); }
        else if (keyEvent.key === 'Escape') { keyEvent.preventDefault(); void finish(false); }
    });
    editor.addEventListener('blur', () => void finish(true));
}

function renderSheetTabs() {
    const key = `${state.activeSheetId}|${state.sheets
        .map((sheet) => `${sheet.id}:${sheet.name}:${sheet.hidden ? 'h' : 'v'}`)
        .join('|')}|${JSON.stringify(Array.from(state.sheetColors || new Map()))}|drag`;
    if (key === sheetTabsKey) return;
    sheetTabsKey = key;
    sheetTabs.innerHTML = '';
    if (sheetReorderLive && !sheetReorderLive.parentNode) sheetTabs.appendChild(sheetReorderLive);
    state.sheets.forEach((sheet, index) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'plexisum-sheet-tab';
        tab.draggable = true;
        tab.setAttribute('data-sheet-id', String(sheet.id));
        tab.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowLeft Alt+ArrowDown Alt+ArrowRight');
        tab.title = 'Drag or Alt+Arrow to reorder · double-click to rename · click the dot to change colour';
        if (sheet.hidden) {
            tab.classList.add('is-hidden');
            tab.title = 'Hidden sheet — click to show · Alt+Arrow reorder · Ctrl+D duplicate · Ctrl+H toggle hidden';
            tab.setAttribute('aria-label', `Show hidden sheet ${sheet.name || 'Sheet'}`);
        }
        const color = sheetColor(sheet);
        if (color) tab.style.setProperty('--plexisum-sheet-color', color);
        const isActive = String(sheet.id) === String(state.activeSheetId);
        // Roving tab stop: aria-selected alone left every native <button> tab
        // in the document tab order. Derive tabindex from the same active flag.
        tab.tabIndex = sheetTabTabIndex(isActive);
        if (isActive) {
            tab.classList.add('is-active');
            tab.setAttribute('aria-selected', 'true');
        } else {
            tab.setAttribute('aria-selected', 'false');
        }
        const dot = document.createElement('span');
        dot.className = 'plexisum-sheet-color';
        labelSheetColorDot(dot, {
            label: `Change colour of sheet ${sheet.name || 'Sheet'}`,
            index: state.sheetColors?.get(String(sheet.id)),
            count: SHEET_COLORS.length,
        });
        dot.addEventListener('click', (event) => { event.stopPropagation(); cycleSheetColor(sheet); });
        dot.addEventListener('keydown', (keyEvent) => {
            if (!sheetColorKeyActivates(keyEvent.key)) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            cycleSheetColor(sheet);
            // renderSheetTabs replaces the dot; restore focus to the same
            // sheet's new dot so repeated presses keep working.
            const moved = Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab'))
                .find((candidate) => String(candidate.dataset.sheetId) === String(sheet.id));
            moved?.querySelector('.plexisum-sheet-color')?.focus?.();
        });
        const label = document.createElement('span');
        label.className = 'plexisum-sheet-label';
        label.textContent = sheet.name || 'Sheet';
        const actions = document.createElement('span');
        actions.className = 'plexisum-sheet-actions';
        actions.setAttribute('role', 'button');
        actions.setAttribute('tabindex', '0');
        actions.setAttribute('aria-label', `Sheet actions for ${sheet.name || 'Sheet'}`);
        actions.textContent = '⋯';
        actions.addEventListener('click', (event) => {
            event.stopPropagation();
            openSheetActionsMenu(event, sheet);
        });
        actions.addEventListener('keydown', (keyEvent) => {
            if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                openSheetActionsMenu(keyEvent, sheet);
            }
        });
        tab.append(dot, label, actions);
        if (!sheet.hidden) tab.setAttribute('aria-label', `Switch to sheet ${sheet.name || 'Sheet'}`);
        tab.addEventListener('click', () => {
            if (sheet.hidden) {
                sheet.hidden = false;
                saveSheetPrefs();
            }
            state.activeSheetId = sheet.id;
            api.renderSheetTabs();
            // Selection path: the rebuild paints aria-selected; re-derive the
            // tab stop so the sheet Tab reaches is the one just selected.
            applySheetTabTabindex(
                Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab')),
                index,
            );
            void api.loadViewport();
        });
        tab.addEventListener('keydown', (keyEvent) => {
            const lower = String(keyEvent.key || '').toLowerCase();
            if ((keyEvent.ctrlKey || keyEvent.metaKey) && lower === 'd') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                void duplicateSheet(sheet);
            } else if ((keyEvent.ctrlKey || keyEvent.metaKey) && lower === 'h') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                void toggleSheetHidden(sheet);
            } else if (keyEvent.altKey && (
                keyEvent.key === 'ArrowUp' || keyEvent.key === 'ArrowLeft'
                || keyEvent.key === 'ArrowDown' || keyEvent.key === 'ArrowRight'
            )) {
                // Same reorder routine as the drop path, so keyboard and mouse
                // moves persist the order identically.
                const backwards = keyEvent.key === 'ArrowUp' || keyEvent.key === 'ArrowLeft';
                const to = index + (backwards ? -1 : 1);
                if (to < 0 || to >= state.sheets.length) return;
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                if (reorderSheet(index, to)) {
                    // renderSheetTabs replaces the focused tab; restore focus
                    // to the moved sheet so repeated presses keep working.
                    const moved = Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab'))
                        .find((candidate) => String(candidate.dataset.sheetId) === String(sheet.id));
                    moved?.focus?.();
                }
            } else if (keyEvent.key === 'Delete' || keyEvent.key === 'Backspace') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                void hideSheet(sheet);
            }
        });
        tab.addEventListener('dblclick', (event) => beginSheetRename(event, sheet, label));
        tab.addEventListener('dragstart', (event) => {
            sheetDragIndex = index;
            tab.classList.add('is-dragging');
            event.dataTransfer?.setData?.('text/plain', String(index));
        });
        tab.addEventListener('dragover', (event) => {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            tab.classList.add('is-drop-target');
        });
        tab.addEventListener('dragleave', () => tab.classList.remove('is-drop-target'));
        tab.addEventListener('drop', (event) => {
            event.preventDefault();
            tab.classList.remove('is-drop-target');
            // The reorder re-renders the strip, so clear the source ghost on
            // every tab before the dragged node is detached.
            sheetTabs.querySelectorAll('.plexisum-sheet-tab.is-dragging')
                .forEach((node) => node.classList.remove('is-dragging'));
            reorderSheet(sheetDragIndex, index);
            sheetDragIndex = -1;
        });
        tab.addEventListener('dragend', () => {
            tab.classList.remove('is-drop-target', 'is-dragging');
            sheetDragIndex = -1;
        });
        tab.addEventListener('contextmenu', (event) => api.openSheetMenu(event, sheet));
        sheetTabs.appendChild(tab);
    });
    // Render path: re-derive the single tab stop from the active sheet after
    // the whole list is rebuilt (covers reorder / duplicate / hide / add too).
    applySheetTabTabindex(
        Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab')),
        state.sheets.findIndex((candidate) => String(candidate.id) === String(state.activeSheetId)),
    );
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'plexisum-sheet-add';
    add.setAttribute('aria-label', 'Add sheet');
    add.textContent = '+';
    add.addEventListener('click', async () => {
        const name = window.prompt('New sheet name:', `Sheet ${state.sheets.length + 1}`);
        if (!name || !name.trim()) return;
        const result = await createSumSheet(state.workbookId, { name: name.trim() });
        if (result?.error) {
            window.showToast(`Could not add sheet: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.sheets.push(result);
        state.activeSheetId = result.id;
        api.renderSheetTabs();
        await api.loadViewport();
    });
    sheetTabs.appendChild(add);
}

function usedRange() {
    let minRow = Infinity;
    let maxRow = -1;
    let minCol = Infinity;
    let maxCol = -1;
    for (const [key, cell] of state.cells) {
        if (!cell) continue;
        const isBlank = cell.value_type === 'blank' && cell.value == null && !cell.formula;
        if (isBlank) continue;
        const { row, column } = api.parseCellKey(key);
        minRow = Math.min(minRow, row);
        maxRow = Math.max(maxRow, row);
        minCol = Math.min(minCol, column);
        maxCol = Math.max(maxCol, column);
    }
    if (maxRow < 0) return { minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 };
    return { minRow, maxRow, minCol, maxCol };
}

function applyConditionalFormats() {
    const rules = state.conditionalFormats || [];
    if (!rules.length) return;
    const sorted = [...rules].sort((a, b) => Number(a.row_start) - Number(b.row_start));
    const styleCache = new Map();
    // Duplicate rules are inherently cross-cell: count normalized values
    // within each duplicate rule's range once, then a cell matches when
    // its value appears more than once in that range. Blank cells are
    // never "duplicates" (Excel semantics).
    const duplicateCounts = new Map();
    for (const rule of sorted) {
        if (String(rule.rule_type) !== 'duplicate') continue;
        const counts = new Map();
        state.cells.forEach((cellData, key) => {
            const { row, column } = api.parseCellKey(key);
            if (
                row < Number(rule.row_start) || row >= Number(rule.row_end)
                || column < Number(rule.column_start) || column >= Number(rule.column_end)
            ) return;
            const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
            if (value == null || value === '') return;
            const normalized = String(value);
            counts.set(normalized, (counts.get(normalized) || 0) + 1);
        });
        duplicateCounts.set(rule.id, counts);
    }
    state.cells.forEach((cellData, key) => {
        const { row, column } = api.parseCellKey(key);
        for (const rule of sorted) {
            if (
                row < Number(rule.row_start) || row >= Number(rule.row_end)
                || column < Number(rule.column_start) || column >= Number(rule.column_end)
            ) continue;
            const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
            const matches = api.conditionalRuleMatches(rule, value, duplicateCounts.get(rule.id));
            if (!matches) continue;
            const merged = { ...(cellData.style || {}), ...(rule.style || {}) };
            styleCache.set(key, merged);
            break;
        }
    });
    state.conditionalStyleCache = styleCache;
}

function conditionalRuleMatches(rule, value, duplicateCounts) {
    const ruleType = rule.rule_type;
    const criteria = rule.criteria || {};
    if (ruleType === 'blank') {
        return value == null || value === '';
    }
    if (ruleType === 'duplicate') {
        if (!duplicateCounts || value == null || value === '') return false;
        return (duplicateCounts.get(String(value)) || 0) > 1;
    }
    if (ruleType === 'text_contains') {
        const needle = String(criteria.text ?? '').toLowerCase();
        return value != null && String(value).toLowerCase().includes(needle);
    }
    if (ruleType === 'cell_value') {
        const operator = criteria.operator || 'gt';
        const target = Number(criteria.value);
        const number = Number(value);
        if (Number.isNaN(number) || Number.isNaN(target)) return false;
        if (operator === 'gt') return number > target;
        if (operator === 'gte') return number >= target;
        if (operator === 'lt') return number < target;
        if (operator === 'lte') return number <= target;
        if (operator === 'eq') return number === target;
        if (operator === 'neq') return number !== target;
        return false;
    }
    return false;
}

function parseFilterColumn(input) {
    const raw = String(input ?? '').trim();
    if (!raw) return null;
    // "B", "B1", or a raw 1-based number like "2".
    if (/^\d+$/.test(raw)) {
        const oneBased = Number(raw);
        return oneBased >= 1 ? oneBased - 1 : null;
    }
    const parsed = parseCellAddress(/^[A-Z]+$/i.test(raw) ? `${raw}1` : raw);
    return parsed ? parsed.column : null;
}

function filterDescription(criterion) {
    const operator = FILTER_OPERATORS.find((o) => o.value === criterion.operator);
    const label = operator ? operator.label : criterion.operator;
    const column = columnLabel(Number(criterion.column));
    if (!operator || !operator.needsValue) return `${column} ${label}`;
    return `${column} ${label} "${formatDisplay(criterion.value)}"`;
}

/**
 * Render the "load more rows/columns" affordance as an overlay bar inside
 * the grid host. The Univer canvas owns the host, so the bar floats above
 * its bottom edge instead of living in the (removed) classic DOM footer.
 * growGrid() expands the seeded extent and reloads the viewport, which
 * paints the larger range into the engine.
 */
function renderLoadMore() {
    // loadViewport() re-runs after unrelated presence/remote deltas, and this
    // bar is a pure function of the bounds below. Skip the teardown/rebuild
    // when nothing visible changed. JSON-encode the scalars (never a delimiter
    // join) and keep the key on the host so a rebuilt grid cannot reuse it.
    // An externally removed bar (no matching child) forces a rebuild.
    const loadMoreKey = JSON.stringify([
        Boolean(state.hasMore),
        Number(state.serverRowCount) || 0,
        Number(state.rowCount) || 0,
        Number(state.serverColumnCount) || 0,
        Number(state.columnCount) || 0,
    ]);
    if (loadMoreKey === gridHostEl._loadMoreRenderKey &&
        gridHostEl.querySelector('.plexisum-load-more')) return;
    gridHostEl._loadMoreRenderKey = loadMoreKey;
    gridHostEl.querySelectorAll('.plexisum-load-more').forEach((el) => el.remove());
    if (!state.hasMore) return;
    const footer = document.createElement('div');
    footer.className = 'plexisum-load-more';
    footer.setAttribute('aria-label', 'Load more rows or columns');
    if (state.serverRowCount > state.rowCount) {
        const growRows = document.createElement('button');
        growRows.type = 'button';
        growRows.className = 'btn btn-secondary btn-sm';
        growRows.append(createIcon('arrow-down'));
        growRows.appendChild(document.createTextNode(` Load more rows (${state.serverRowCount} total)`));
        growRows.addEventListener('click', () => void api.growGrid(50, 0));
        footer.appendChild(growRows);
    }
    if (state.serverColumnCount > state.columnCount) {
        const growCols = document.createElement('button');
        growCols.type = 'button';
        growCols.className = 'btn btn-secondary btn-sm';
        growCols.append(createIcon('arrow-right'));
        growCols.appendChild(document.createTextNode(` Load more columns (${state.serverColumnCount} total)`));
        growCols.addEventListener('click', () => void api.growGrid(0, 12));
        footer.appendChild(growCols);
    }
    gridHostEl.appendChild(footer);
}

async function mountUniver() {
    if (state.disposed) return;
    state.univerMounting = true;
    api.setBusy(true, 'Starting Univer renderer...');
    // The Univer workbench renders its own DOM inside the host; clear any
    // prior surface (spinner, load-more bar) so the two never overlap.
    gridHostEl.innerHTML = '';
    try {
        const { mountUniverRenderer } = await import('../univer-renderer.js');
        const testHookEnabled = readStorage('plexisum.test-hook') === '1';
        // Render-quality preference: cap the engine's devicePixelRatio so
        // large workbooks can trade fidelity for GPU/CPU headroom. 0 (or
        // absent) disables the cap and renders at the device's native
        // ratio. The render bench sets the same key, so it still works.
        let maxPixelRatio;
        const pixelRatioSetting = readStorage('plexisum.maxPixelRatio');
        if (pixelRatioSetting !== null) {
            const override = Number(pixelRatioSetting);
            if (Number.isFinite(override) && override >= 0) maxPixelRatio = override;
        }
        state.univerHandle = await mountUniverRenderer(gridHostEl, {
            viewport: api.stateToViewport(),
            workbookId: state.workbookId,
            sheetId: state.activeSheetId,
            readOnly: !state.canEdit,
            readOnlyRanges: state.readOnlyRanges,
            debug: testHookEnabled,
            maxPixelRatio,
            onEdit: async (operation) => {
                if (!state.canEdit) return;
                // Protected ranges are enforced the same way as the
                // classic grid: drop cells that fall inside a
                // read-only range (structural ops keep their anchor
                // cell; the server rejects them if they touch a
                // protected area).
                const isStructural = [
                    'insert_rows',
                    'insert_columns',
                    'delete_rows',
                    'delete_columns',
                ].includes(operation.operation_type);
                const cells = isStructural
                    ? operation.cells || []
                    : (operation.cells || []).filter(
                        (cell) => !api.isProtectedCell(Number(cell.row), Number(cell.column)),
                    );
                if (!cells.length) return;
                const payload = {
                    operation_id: newOperationId(),
                    operation_type: operation.operation_type,
                    base_revision: state.revision,
                    cells,
                };
                // Univer has already painted the edit; just persist it.
                api.enqueueCellOp(payload);
            },
            // Keep the workspace chrome (formula bar + format toolbar)
            // tracking the engine's active cell: Univer paints to canvas,
            // so the workspace must learn selection changes through the
            // adapter instead of DOM events.
            // Univer emits freeze-pane and data-validation commands when
            // the user changes them through the engine's own UI. The
            // server owns those states, so persist each change via REST
            // and reload the viewport to repaint from the authoritative
            // snapshot (suppressed engine commands never reach here).
            onPresentationChange: async (change) => {
                if (!state.canEdit || state.disposed) return;
                try {
                    if (change?.kind === 'freeze') {
                        const result = await setSumFreeze(
                            state.workbookId,
                            state.activeSheetId,
                            Number(change.freeze_rows) || 0,
                            Number(change.freeze_columns) || 0,
                        );
                        if (result?.error) {
                            window.showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        state.freeze = {
                            freeze_rows: Number(result.freeze_rows) || 0,
                            freeze_columns: Number(result.freeze_columns) || 0,
                        };
                        await api.loadViewport();
                        api.setStatus('Freeze panes updated', 'success');
                    } else if (change?.kind === 'validation') {
                        let savedMessage = null;
                        if (change.action === 'set' && change.rule) {
                            const result = await setSumValidation(
                                state.workbookId,
                                state.activeSheetId,
                                change.rule,
                            );
                            if (result?.error) {
                                window.showToast(`Could not save validation rule: ${result.error.message || 'request failed'}`, 'error');
                                return;
                            }
                            savedMessage = 'Validation rule saved';
                        } else if (change.action === 'delete' && change.ruleId) {
                            const result = await deleteSumValidation(
                                state.workbookId,
                                state.activeSheetId,
                                change.ruleId,
                            );
                            if (result?.error) {
                                window.showToast(`Could not remove validation rule: ${result.error.message || 'request failed'}`, 'error');
                                return;
                            }
                            savedMessage = 'Validation rule removed';
                        } else if (change.action === 'clear') {
                            const rules = state.validations || [];
                            for (const rule of rules) {
                                await deleteSumValidation(state.workbookId, state.activeSheetId, rule.id);
                            }
                            savedMessage = 'Validation rules cleared';
                        }
                        await api.loadViewport();
                        if (savedMessage) api.setStatus(savedMessage, 'success');
                    }
                } catch (error) {
                    window.showToast(`Could not save change: ${error?.message || 'request failed'}`, 'error');
                }
            },
            onSelectionChange: (ranges) => {
                if (state.disposed) return;
                const range = Array.isArray(ranges) ? ranges[0] : null;
                if (!range) return;
                const row = Number(range.startRow);
                const column = Number(range.startColumn);
                if (Number.isNaN(row) || Number.isNaN(column)) return;
                // Track the full selection bounds for the Sort action
                // (anchor + extent; Univer end indices are inclusive).
                const endRow = Number.isFinite(Number(range.endRow)) ? Number(range.endRow) : row;
                const endColumn = Number.isFinite(Number(range.endColumn)) ? Number(range.endColumn) : column;
                state.selectedRange = {
                    startRow: Math.min(row, endRow),
                    startColumn: Math.min(column, endColumn),
                    endRow: Math.max(row, endRow),
                    endColumn: Math.max(column, endColumn),
                };
                if (row === state.selectedRow && column === state.selectedColumn) {
                    return;
                }
                // selectCell syncs the formula bar + format bar; there is
                // no DOM cell surface to focus.
                api.selectCell(row, column);
            },
            onReady: () => {
                api.setStatus('Univer renderer active', 'success');
            },
        });
        // Test hook: the e2e suite reads cell values back through the
        // engine to verify remote deltas. Opt-in via localStorage so the
        // production surface stays clean.
        if (testHookEnabled) {
            window.__plexisumSumHandle = state.univerHandle;
        }
        api.setBusy(false);
    } catch (error) {
        api.setStatus('Spreadsheet renderer could not start', 'error');
        window.showToast(
            `Spreadsheet renderer unavailable: ${error?.message || 'failed to load'}`,
            'error',
        );
        // Log the full failure so engine/environment incompatibilities are
        // diagnosable from the console instead of only a toast. Univer is
        // the only renderer: there is no fallback surface to switch to.
        console.error('PlexiSum: Univer renderer mount failed', error);
        // Show a retry button so the user can recover without a full page
        // reload. The button is placed inside the grid host so it
        // integrates with the existing busy/error chrome.
        const retryHost = gridHostEl;
        retryHost.innerHTML = '';
        const retryContainer = document.createElement('div');
        retryContainer.className = 'plexisum-grid-loading';
        retryContainer.setAttribute('role', 'alert');
        retryContainer.style.display = 'flex';
        retryContainer.style.flexDirection = 'column';
        retryContainer.style.alignItems = 'center';
        retryContainer.style.gap = '12px';
        const retryIcon = createIcon('arrow-clockwise');
        retryIcon.style.fontSize = '32px';
        retryIcon.style.color = 'var(--error, #f87171)';
        retryContainer.appendChild(retryIcon);
        const retryMessage = document.createElement('span');
        retryMessage.textContent = error?.message || 'Failed to load spreadsheet engine';
        retryMessage.style.color = 'var(--text-secondary)';
        retryMessage.style.fontSize = 'var(--text-sm)';
        retryContainer.appendChild(retryMessage);
        const retryButton = document.createElement('button');
        retryButton.type = 'button';
        retryButton.className = 'btn btn-primary btn-sm';
        retryButton.append(createIcon('arrow-clockwise'));
        retryButton.appendChild(document.createTextNode(' Retry'));
        retryButton.addEventListener('click', () => void api.mountUniver());
        retryContainer.appendChild(retryButton);
        retryHost.appendChild(retryContainer);
    } finally {
        state.univerMounting = false;
        api.setBusy(false);
    }
}

function unmountUniver() {
    if (state.univerHandle) {
        try {
            state.univerHandle.dispose();
        } catch {
            // ignore
        }
        state.univerHandle = null;
        if (window.__plexisumSumHandle) window.__plexisumSumHandle = null;
    }
    gridHostEl.innerHTML = '';
}

function stateToViewport() {
    return {
        revision: state.revision,
        cells: Array.from(state.cells.entries()).map(([key, cell]) => {
            const { row, column } = api.parseCellKey(key);
            return { row, column, ...cell };
        }),
        // Presentation metadata so the FIRST mount paints freeze panes,
        // conditional formats, validations, filters, and hidden rows in
        // the same pass as the seeded cells (the initial seed uses this
        // payload before the first full loadViewport() round-trip lands).
        freeze: state.freeze,
        conditional_formats: state.conditionalFormats,
        validations: state.validations,
        filters: state.filters,
        hidden_rows: Array.from(state.hiddenRows),
        row_count: state.serverRowCount,
        column_count: state.serverColumnCount,
    };
}

async function refreshNamedRanges() {
    const result = await listSumFeatures(state.workbookId);
    const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
    const map = namedRangesFromFeatures(features);
    state.formulaRuntime.setNamedRanges(map);
    state.formulaRuntime.indexFormulas();
    const computed = state.formulaRuntime.recomputeAll();
    for (const [key, value] of computed) {
        const cell = state.cells.get(key);
        if (cell && (cell.computed === undefined || cell.computed === null)) cell.computed = value;
    }
    return features;
}

/**
 * Evaluate a formula against the live cell map with one or more cell
 * values overridden (used by goal seek, solver, and data tables).
 * Direct cell references see the substitution; range reads fall back to
 * the live values (the input cells of a what-if model are single cells).
 */
function evaluateFormulaWithSubstitutions(formula, substitutions) {
    const runtime = state.formulaRuntime;
    runtime.engine.cache.clear();
    const resolver = (sheet, row, col) => {
        const key = api.cellKey(row, col);
        if (substitutions && substitutions.has(key)) {
            const value = substitutions.get(key);
            return {
                value_type: typeof value === 'number' ? 'number' : 'text',
                value,
                formula: null,
                computed: value,
            };
        }
        return state.cells.get(key) || null;
    };
    return runtime.engine.evaluate(`=${formula}`, resolver);
}

function classifyLiteral(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (text === '') return { value_type: 'blank', value: null };
    if (/^-?\d+(\.\d+)?$/.test(text)) return { value_type: 'number', value: Number(text) };
    return { value_type: 'text', value: String(raw) };
}

/**
 * Write a batch of cell values locally (optimistic), recompute affected
 * formulas, and enqueue one idempotent set_cell op. Used by scenario
 * apply and data-table insertion. When `literal` is true, values are
 * written as numbers/text only (never formulas).
 */
async function applyCellValues(cells, { literal = false } = {}) {
    if (state.busy || !state.canEdit) return;
    const changes = [];
    const forward = [];
    const inverse = [];
    let needReindex = false;
    for (const entry of cells) {
        const row = Number(entry?.row);
        const column = Number(entry?.column);
        if (!Number.isInteger(row) || !Number.isInteger(column)) continue;
        if (api.isProtectedCell(row, column)) continue;
        const previous = state.cells.get(api.cellKey(row, column)) || {};
        if (previous.formula) needReindex = true;
        const parsed = literal
            ? api.classifyLiteral(entry?.value)
            : classifyValue(entry?.value == null || entry.value === '' ? '' : String(entry.value));
        const nextCell = {
            value_type: parsed.value_type,
            value: parsed.value,
            formula: parsed.value_type === 'formula' ? parsed.value : null,
            computed: null,
            style: previous.style || null,
            revision: state.revision,
        };
        state.cells.set(api.cellKey(row, column), nextCell);
        changes.push({ row, column });
        forward.push(api.cellEntry(row, column, nextCell));
        inverse.push(api.cellEntry(row, column, previous));
    }
    if (!changes.length) return;
    if (needReindex) state.formulaRuntime.indexFormulas();
    state.formulaRuntime.syncCells(changes);
    const computed = state.formulaRuntime.recomputeAffected(changes);
    for (const [key, value] of computed) {
        const cell = state.cells.get(key);
        if (cell) cell.computed = value;
    }
    if (state.univerHandle) {
        state.univerHandle.setViewport({
            cells: changes.map(({ row, column }) => ({
                row,
                column,
                ...state.cells.get(api.cellKey(row, column)),
            })),
        });
    }
    api.selectCell(state.selectedRow, state.selectedColumn);
    const payload = {
        operation_id: newOperationId(),
        operation_type: 'set_cell',
        base_revision: state.revision,
        cells: changes.map(({ row, column }) => {
            const cell = state.cells.get(api.cellKey(row, column));
            return {
                row,
                column,
                value_type: cell.value_type,
                value: cell.value,
                formula: cell.formula,
                style: cell.style,
            };
        }),
    };
    api.pushUndo('set_cell', forward, inverse);
    api.enqueueCellOp(payload);
}

function formulaAtAddress(addressText) {
    const addr = parseCellAddress(addressText);
    if (!addr) return { error: 'Enter a valid cell address like A1.' };
    const cell = state.cells.get(api.cellKey(addr.row, addr.column));
    if (!cell || !cell.formula) return { error: 'That cell does not contain a formula.' };
    return { row: addr.row, column: addr.column, formula: cell.formula };
}

    // ── Name box: jump to a cell or range by address ───────────────────────
    function parseAddressRange(text) {
        const raw = String(text ?? '').trim().toUpperCase();
        if (!raw) return null;
        const parts = raw.split(':');
        if (parts.length > 2) return null;
        const first = parseCellAddress(parts[0]);
        if (!first) return null;
        const second = parts.length === 2 ? parseCellAddress(parts[1]) : first;
        if (!second) return null;
        const inRange = (r, c) => r >= 0 && r <= MAX_ROWS - 1 && c >= 0 && c <= MAX_COLUMNS - 1;
        if (!inRange(first.row, first.column) || !inRange(second.row, second.column)) return null;
        return {
            startRow: Math.min(first.row, second.row),
            startColumn: Math.min(first.column, second.column),
            endRow: Math.max(first.row, second.row),
            endColumn: Math.max(first.column, second.column),
            single: parts.length === 1,
        };
    }

    function selectRange(startRow, startColumn, endRow, endColumn) {
        const r0 = clampIndex(Math.min(startRow, endRow), 0, MAX_ROWS - 1);
        const r1 = clampIndex(Math.max(startRow, endRow), 0, MAX_ROWS - 1);
        const c0 = clampIndex(Math.min(startColumn, endColumn), 0, MAX_COLUMNS - 1);
        const c1 = clampIndex(Math.max(startColumn, endColumn), 0, MAX_COLUMNS - 1);
        state.selectedRange = { startRow: r0, startColumn: c0, endRow: r1, endColumn: c1 };
        api.selectCell(r0, c0);
        renderFillHandle();
        renderVirtualRows();
        if (gridHostEl && typeof gridHostEl.setAttribute === 'function') {
            gridHostEl.setAttribute('aria-rowindex', String(r0 + 1));
            gridHostEl.setAttribute('aria-colindex', String(c0 + 1));
        }
        return state.selectedRange;
    }

    function jumpToAddress(text) {
        let raw = String(text ?? '').trim();
        if (!raw) return false;
        // Named ranges resolve through the same formula engine that evaluates
        // formulas, so the Name box understands workbook-defined names too.
        const named = state.formulaRuntime?.engine?.namedRanges?.[raw.toUpperCase()];
        if (!parseAddressRange(raw) && typeof named === 'string') raw = named;
        const range = parseAddressRange(raw);
        if (!range) {
            api.setStatus(`"${raw}" is not a valid cell address`, 'error');
            return false;
        }
        selectRange(range.startRow, range.startColumn, range.endRow, range.endColumn);
        const label = range.single
            ? cellAddress(range.startRow, range.startColumn)
            : `${cellAddress(range.startRow, range.startColumn)}:${cellAddress(range.endRow, range.endColumn)}`;
        const nameBox = root.querySelector('.plexisum-name-box');
        if (nameBox) nameBox.value = label;
        api.setStatus(`Selected ${label}`, 'success');
        return true;
    }

    // ── Accessible semantics + virtualized rows ────────────────────────────
    // The sheet can address 1,000,000 rows. Rendering them all would be
    // impossible, so only the visible slice (plus overscan) exists in the DOM
    // as an accessibility tree; the canvas remains the visual surface.
    let virtualWindowKey = null;
    // Rows currently in the a11y tree, keyed by absolute row index. A scroll
    // shifts the window by a row or two, so the overlapping rows are reused
    // instead of tearing down and recreating the whole slice (and every cell
    // in it) on each frame.
    const virtualRowEls = new Map();
    // Everything a rendered row's contents depend on besides its index. When
    // it changes the pooled rows would be stale, so the pool is rebuilt.
    let virtualRowShape = null;
    const A11Y_ROW_HEIGHT = 24;

    function a11yRowsEl() {
        let host = gridHostEl?.querySelector?.('.plexisum-a11y-rows');
        if (!host && gridHostEl?.appendChild) {
            host = document.createElement('div');
            host.className = 'plexisum-a11y-rows';
            host.setAttribute('role', 'rowgroup');
            host.setAttribute('aria-label', 'Visible grid rows');
            gridHostEl.appendChild(host);
        }
        return host;
    }

    function virtualCellLabel(row, column) {
        const cellData = state.cells.get(api.cellKey(row, column));
        const value = cellData?.value_type === 'formula'
            ? (cellData.computed ?? cellData.formula ?? '')
            : (cellData?.value ?? '');
        return `${columnLabel(column)}${row + 1}${value == null || value === '' ? '' : ` ${String(value)}`}`;
    }

    function buildVirtualRow(row, columnCount, range, rowHeight) {
        const rowEl = document.createElement('div');
        rowEl.className = 'plexisum-a11y-row';
        rowEl.setAttribute('role', 'row');
        rowEl.setAttribute('aria-rowindex', String(row + 1));
        rowEl.style.height = `${rowHeight}px`;
        const header = document.createElement('div');
        header.className = 'plexisum-a11y-rowheader';
        header.setAttribute('role', 'rowheader');
        header.setAttribute('aria-rowindex', String(row + 1));
        header.textContent = String(row + 1);
        rowEl.appendChild(header);
        const selectedRowStart = Math.min(range.startRow, range.endRow);
        const selectedRowEnd = Math.max(range.startRow, range.endRow);
        const selectedColumnStart = Math.min(range.startColumn, range.endColumn);
        const selectedColumnEnd = Math.max(range.startColumn, range.endColumn);
        for (let column = 0; column < columnCount; column += 1) {
            const cell = document.createElement('div');
            cell.className = 'plexisum-a11y-cell';
            cell.setAttribute('role', 'gridcell');
            cell.setAttribute('aria-rowindex', String(row + 1));
            cell.setAttribute('aria-colindex', String(column + 1));
            const selected = row >= selectedRowStart && row <= selectedRowEnd
                && column >= selectedColumnStart && column <= selectedColumnEnd;
            cell.setAttribute('aria-selected', selected ? 'true' : 'false');
            cell.setAttribute('aria-label', virtualCellLabel(row, column));
            rowEl.appendChild(cell);
        }
        return rowEl;
    }

    // A reused row keeps its structure (same row, same shape), but the cell
    // values behind it may have changed since it was built; re-sync the labels
    // so a reused row is never staler than a rebuilt one.
    function refreshVirtualRowLabels(rowEl, row, columnCount) {
        const cells = rowEl.children;
        for (let column = 0; column < columnCount; column += 1) {
            const cell = cells[column + 1];
            if (cell) cell.setAttribute('aria-label', virtualCellLabel(row, column));
        }
    }

    function renderVirtualRows(force = false) {
        const host = a11yRowsEl();
        if (!host) return null;
        const rowHeight = state.rowHeights?.values?.().next?.().value || A11Y_ROW_HEIGHT;
        const view = computeVisibleWindow({
            scrollTop: state.scrollTop ?? gridHostEl.scrollTop ?? 0,
            viewportHeight: gridHostEl.clientHeight || 600,
            rowHeight,
            totalRows: MAX_ROWS,
            overscan: 8,
        });
        const columnCount = Math.max(1, Math.min(state.columnCount || 52, 52));
        const range = state.selectedRange || {
            startRow: state.selectedRow, startColumn: state.selectedColumn,
            endRow: state.selectedRow, endColumn: state.selectedColumn,
        };
        const key = `${view.startRow}:${view.endRow}:${columnCount}:${range.startRow}:${range.startColumn}:${range.endRow}:${range.endColumn}`;
        if (!force && key === virtualWindowKey) return host;
        virtualWindowKey = key;

        host.style.transform = `translateY(${view.offsetY}px)`;
        gridHostEl.setAttribute?.('aria-rowcount', String(MAX_ROWS));
        gridHostEl.setAttribute?.('aria-colcount', String(MAX_COLUMNS));

        const shape = `${columnCount}:${range.startRow}:${range.startColumn}:${range.endRow}:${range.endColumn}:${view.rowHeight}`;
        if (force || shape !== virtualRowShape || !host.firstChild) {
            virtualRowShape = shape;
            virtualRowEls.clear();
            host.innerHTML = '';
            for (let row = view.startRow; row <= view.endRow; row += 1) {
                const rowEl = buildVirtualRow(row, columnCount, range, view.rowHeight);
                virtualRowEls.set(row, rowEl);
                host.appendChild(rowEl);
            }
            return host;
        }

        // Scroll-only change: keep the rows that are still inside the window
        // and only create the ones entering it. Walk bottom-up so a new row is
        // inserted before its already-rendered successor and the slice keeps
        // its row order without re-appending the kept rows.
        for (const [row, rowEl] of virtualRowEls) {
            if (row < view.startRow || row > view.endRow) {
                rowEl.remove();
                virtualRowEls.delete(row);
            } else {
                refreshVirtualRowLabels(rowEl, row, columnCount);
            }
        }
        let nextRowEl = null;
        for (let row = view.endRow; row >= view.startRow; row -= 1) {
            let rowEl = virtualRowEls.get(row);
            if (!rowEl) {
                rowEl = buildVirtualRow(row, columnCount, range, view.rowHeight);
                virtualRowEls.set(row, rowEl);
                if (nextRowEl) host.insertBefore(rowEl, nextRowEl);
                else host.appendChild(rowEl);
            }
            nextRowEl = rowEl;
        }
        return host;
    }

    function installVirtualGrid() {
        if (!gridHostEl || gridHostEl.dataset?.virtualGridInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.virtualGridInstalled = '1';
        // Scroll fires far faster than paint. renderVirtualRows() reads layout
        // (gridHostEl.scrollTop / clientHeight) on every call, so coalesce the
        // burst into at most one pass per animation frame.
        let scrollFrame = 0;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        gridHostEl.addEventListener?.('scroll', () => {
            if (scrollFrame) return;
            scrollFrame = scheduleFrame(() => {
                scrollFrame = 0;
                renderVirtualRows();
            });
        }, { passive: true });
        renderVirtualRows(true);
    }

    installVirtualGrid();

    // ── Column / row resize by dragging ────────────────────────────────────
    const MIN_COLUMN_WIDTH = 24;
    const MAX_COLUMN_WIDTH = 600;
    const MIN_ROW_HEIGHT = 16;
    const MAX_ROW_HEIGHT = 240;

    function renderRowHeaderStrip() {
        const host = root.querySelector('.plexisum-row-headers');
        if (!host) return;
        // loadViewport() re-runs after unrelated presence/remote deltas, and
        // the row headers are a pure function of the visible row count. Keep
        // the key on the host so a rebuilt surface cannot reuse it, and force
        // a rebuild when the strip was externally cleared.
        const count = Math.max(1, Math.min(state.rowCount || 50, 200));
        const key = JSON.stringify([count]);
        if (key === host._rowHeaderRenderKey && host.firstChild) return;
        host._rowHeaderRenderKey = key;
        host.innerHTML = '';
        for (let row = 0; row < count; row += 1) {
            const header = document.createElement('div');
            header.className = 'plexisum-row-header';
            header.setAttribute('role', 'rowheader');
            header.setAttribute('aria-label', `Row ${row + 1}`);
            header.textContent = String(row + 1);
            const grip = document.createElement('span');
            grip.className = 'plexisum-row-resize-grip';
            grip.setAttribute('role', 'separator');
            grip.setAttribute('aria-label', `Resize row ${row + 1}`);
            grip.dataset.resizeIndex = String(row);
            labelResizeGrip(grip, {
                min: MIN_ROW_HEIGHT,
                max: MAX_ROW_HEIGHT,
                value: state.rowHeights.get(row) ?? GRID_ROW_HEIGHT,
                label: `Resize row ${row + 1}`,
                orientation: 'horizontal',
            });
            grip.addEventListener('mousedown', (event) => {
                event.stopPropagation();
                beginRowResize(event, row);
            });
            // Keyboard parity with the drag path for row heights.
            grip.addEventListener('keydown', (event) => {
                const current = state.rowHeights.get(row) ?? GRID_ROW_HEIGHT;
                const next = resizeSizeFromKey(event.key, current, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT);
                if (next === null) return;
                event.preventDefault();
                event.stopPropagation();
                applyRowHeight(row, next);
                grip.setAttribute('aria-valuenow', String(next));
                api.setStatus(`Row ${row + 1} resized`, 'success');
            });
            header.appendChild(grip);
            host.appendChild(header);
        }
    }

    function applyResizeToEngine(kind, index, size) {
        const handle = state.univerHandle;
        if (!handle) return;
        if (kind === 'column' && typeof handle.setColumnWidths === 'function') {
            handle.setColumnWidths([{ column: index, width: size }]);
        } else if (kind === 'row') {
            if (typeof handle.setRowHeights === 'function') handle.setRowHeights([{ row: index, height: size }]);
            else if (typeof handle.setRowHeight === 'function') handle.setRowHeight(index, size);
        }
    }

    // Shared size writers: the pointer drag and the keyboard handler both go
    // through these, so arrow keys mutate exactly the same state and engine
    // size as a mouse resize.
    function applyColumnWidth(column, width) {
        const value = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(width)));
        state.columnWidths.set(column, value);
        applyResizeToEngine('column', column, value);
        document.documentElement?.style?.setProperty?.(`--plexisum-col-${column}-width`, `${value}px`);
        return value;
    }

    function applyRowHeight(row, height) {
        const value = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, Math.round(height)));
        state.rowHeights.set(row, value);
        applyResizeToEngine('row', row, value);
        return value;
    }

    function updateResizeGripValue(kind, index, value) {
        const selector = kind === 'column'
            ? `.plexisum-col-resize-grip[data-resize-index="${index}"]`
            : `.plexisum-row-resize-grip[data-resize-index="${index}"]`;
        root.querySelector(selector)?.setAttribute?.('aria-valuenow', String(value));
    }

    function beginColumnResize(event, column) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        const startX = Number(event.clientX) || 0;
        const startWidth = state.columnWidths.get(column) ?? GRID_COLUMN_WIDTH;
        // mousemove fires far faster than paint. Each run writes engine state
        // and a CSS custom property on <html>, so keep the latest width and
        // apply it at most once per animation frame (last event wins).
        let resizeFrame = 0;
        let latestWidth = startWidth;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        const cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
            ? globalThis.cancelAnimationFrame.bind(globalThis)
            : clearTimeout;
        const apply = () => {
            resizeFrame = 0;
            const value = applyColumnWidth(column, latestWidth);
            updateResizeGripValue('column', column, value);
        };
        const move = (moveEvent) => {
            latestWidth = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, startWidth + Number(moveEvent.clientX) - startX));
            if (resizeFrame) return;
            resizeFrame = scheduleFrame(apply);
        };
        const end = () => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            if (resizeFrame) {
                try { cancelFrame(resizeFrame); } catch {}
                apply();
            }
            api.setStatus(`Column ${columnLabel(column)} resized`, 'success');
        };
        move.startWidth = startWidth;
        beginColumnResize._active = { move, end };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', end);
        if (typeof event.preventDefault === 'function') event.preventDefault();
        return true;
    }

    function beginRowResize(event, row) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        const startY = Number(event.clientY) || 0;
        const startHeight = state.rowHeights.get(row) ?? GRID_ROW_HEIGHT;
        // Same burst coalescing as column resize: one engine height write per
        // animation frame instead of one per mousemove.
        let resizeFrame = 0;
        let latestHeight = startHeight;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        const cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
            ? globalThis.cancelAnimationFrame.bind(globalThis)
            : clearTimeout;
        const apply = () => {
            resizeFrame = 0;
            const value = applyRowHeight(row, latestHeight);
            updateResizeGripValue('row', row, value);
        };
        const move = (moveEvent) => {
            latestHeight = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, startHeight + Number(moveEvent.clientY) - startY));
            if (resizeFrame) return;
            resizeFrame = scheduleFrame(apply);
        };
        const end = () => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            if (resizeFrame) {
                try { cancelFrame(resizeFrame); } catch {}
                apply();
            }
            api.setStatus(`Row ${row + 1} resized`, 'success');
        };
        beginRowResize._active = { move, end };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', end);
        if (typeof event.preventDefault === 'function') event.preventDefault();
        return true;
    }

    // ── Drag range selection ───────────────────────────────────────────────
    // The engine paints to a canvas; this overlay is the DOM affordance that
    // highlights the selected block and lets a pointer drag extend it.
    const GRID_ROW_HEIGHT = 24;
    const GRID_COLUMN_WIDTH = 96;
    const GRID_ROW_HEADER_WIDTH = 48;
    const GRID_COLUMN_HEADER_HEIGHT = 24;
    let dragAnchor = null;
    let dragging = false;
    // mousemove fires far faster than paint. Each drag run used to read layout
    // (cellFromPoint -> getBoundingClientRect) and rewrite the selection
    // overlay styles on every event. Cache the host rect once per drag and
    // coalesce the DOM writes into one animation frame (last move wins).
    const dragScheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
        ? globalThis.requestAnimationFrame.bind(globalThis)
        : (cb) => setTimeout(cb, 0);
    const dragCancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
        ? globalThis.cancelAnimationFrame.bind(globalThis)
        : clearTimeout;
    let selectionFrame = 0;
    let selectionRect = null;
    let fillFrame = 0;
    let fillRect = null;

    function selectionOverlayEl() {
        let overlay = gridHostEl?.querySelector?.('.plexisum-selection-overlay');
        if (!overlay && gridHostEl?.appendChild) {
            overlay = document.createElement('div');
            overlay.className = 'plexisum-selection-overlay';
            overlay.setAttribute('aria-hidden', 'true');
            gridHostEl.appendChild(overlay);
        }
        return overlay;
    }

    function renderSelectionOverlay() {
        const overlay = selectionOverlayEl();
        if (!overlay) return;
        const range = state.selectedRange;
        if (!range) { overlay.classList.remove('is-visible'); return; }
        const r0 = Math.min(range.startRow, range.endRow);
        const r1 = Math.max(range.startRow, range.endRow);
        const c0 = Math.min(range.startColumn, range.endColumn);
        const c1 = Math.max(range.startColumn, range.endColumn);
        overlay.style.left = `${GRID_ROW_HEADER_WIDTH + c0 * GRID_COLUMN_WIDTH}px`;
        overlay.style.top = `${GRID_COLUMN_HEADER_HEIGHT + r0 * GRID_ROW_HEIGHT}px`;
        overlay.style.width = `${(c1 - c0 + 1) * GRID_COLUMN_WIDTH}px`;
        overlay.style.height = `${(r1 - r0 + 1) * GRID_ROW_HEIGHT}px`;
        overlay.classList.add('is-visible');
        overlay.classList.toggle('is-range', r0 !== r1 || c0 !== c1);
        renderFillHandle();
    }

    function cellFromPoint(clientX, clientY, cachedRect) {
        const rect = cachedRect || gridHostEl?.getBoundingClientRect?.() || { left: 0, top: 0 };
        const x = Number(clientX) - Number(rect.left) - GRID_ROW_HEADER_WIDTH;
        const y = Number(clientY) - Number(rect.top) - GRID_COLUMN_HEADER_HEIGHT;
        const column = clampIndex(Math.floor(x / GRID_COLUMN_WIDTH), 0, MAX_COLUMNS - 1);
        const row = clampIndex(Math.floor(y / GRID_ROW_HEIGHT), 0, MAX_ROWS - 1);
        return { row, column };
    }

    function beginDragSelection(event) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        if (event.target?.classList?.contains('plexisum-fill-handle')) return false;
        selectionRect = gridHostEl?.getBoundingClientRect?.() || null;
        const cell = cellFromPoint(event.clientX, event.clientY, selectionRect);
        // Shift-click extends the current selection from its original anchor
        // instead of starting a new one; the anchor also drives any drag that
        // follows, matching spreadsheet behaviour.
        if (event.shiftKey && state.selectedRange) {
            dragAnchor = {
                row: state.selectedRange.startRow,
                column: state.selectedRange.startColumn,
            };
        } else {
            dragAnchor = cell;
        }
        dragging = true;
        state.selectedRange = {
            startRow: dragAnchor.row, startColumn: dragAnchor.column,
            endRow: cell.row, endColumn: cell.column,
        };
        api.selectCell(cell.row, cell.column);
        renderSelectionOverlay();
        if (typeof event.preventDefault === 'function') event.preventDefault();
        document.addEventListener?.('mousemove', updateDragSelection);
        document.addEventListener?.('mouseup', endDragSelection);
        return true;
    }

    function updateDragSelection(event) {
        if (!dragging || !dragAnchor) return false;
        const cell = cellFromPoint(event.clientX, event.clientY, selectionRect);
        state.selectedRange = {
            startRow: dragAnchor.row,
            startColumn: dragAnchor.column,
            endRow: cell.row,
            endColumn: cell.column,
        };
        // State math stays per-event (cheap, no layout read); the overlay's
        // style/class writes are deferred and coalesced to one frame.
        if (!selectionFrame) {
            selectionFrame = dragScheduleFrame(() => {
                selectionFrame = 0;
                renderSelectionOverlay();
            });
        }
        return true;
    }

    function endDragSelection() {
        if (!dragging) return false;
        dragging = false;
        document.removeEventListener?.('mousemove', updateDragSelection);
        document.removeEventListener?.('mouseup', endDragSelection);
        if (selectionFrame) {
            try { dragCancelFrame(selectionFrame); } catch (_err) { /* noop */ }
            selectionFrame = 0;
        }
        renderSelectionOverlay();
        selectionRect = null;
        return true;
    }

    function installDragSelection() {
        if (!gridHostEl || gridHostEl.dataset?.dragSelectionInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.dragSelectionInstalled = '1';
        gridHostEl.addEventListener?.('mousedown', beginDragSelection);
    }

    installDragSelection();

    // ── Fill handle ────────────────────────────────────────────────────────
    let fillSource = null;
    let fillTarget = null;
    let filling = false;

    function fillHandleEl() {
        let handle = gridHostEl?.querySelector?.('.plexisum-fill-handle');
        if (!handle && gridHostEl?.appendChild) {
            handle = document.createElement('div');
            handle.className = 'plexisum-fill-handle';
            labelFillHandle(handle, { label: 'Drag to fill a series' });
            gridHostEl.appendChild(handle);
        }
        return handle;
    }

    function renderFillHandle() {
        const handle = fillHandleEl();
        if (!handle) return;
        const range = state.selectedRange;
        if (!range || state.canEdit === false) {
            handle.style.display = 'none';
            return;
        }
        const r1 = Math.max(range.startRow, range.endRow);
        const c1 = Math.max(range.startColumn, range.endColumn);
        handle.style.left = `${GRID_ROW_HEADER_WIDTH + (c1 + 1) * GRID_COLUMN_WIDTH - 5}px`;
        handle.style.top = `${GRID_COLUMN_HEADER_HEIGHT + (r1 + 1) * GRID_ROW_HEIGHT - 5}px`;
        handle.style.display = 'block';
    }

    // Build the fill source from the current selection. Shared by the pointer
    // drag and the keyboard fill so both paths write the identical series.
    function buildFillSource() {
        const range = state.selectedRange;
        if (!range || state.canEdit === false) return null;
        const r0 = Math.min(range.startRow, range.endRow);
        const r1 = Math.max(range.startRow, range.endRow);
        const c0 = Math.min(range.startColumn, range.endColumn);
        const c1 = Math.max(range.startColumn, range.endColumn);
        const values = [];
        for (let r = r0; r <= r1; r += 1) {
            for (let c = c0; c <= c1; c += 1) {
                const cell = state.cells.get(api.cellKey(r, c));
                // Carry the formula text (not its computed value) so the fill
                // series can shift relative references. Plain values keep the
                // original behaviour.
                const raw = cell?.value_type === 'formula'
                    ? (cell?.formula ? `=${cell.formula}` : (cell?.computed ?? ''))
                    : (cell?.value ?? '');
                values.push(raw);
            }
        }
        return { r0, r1, c0, c1, values };
    }

    function beginFillDrag(event) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        const source = buildFillSource();
        if (!source) return false;
        fillSource = source;
        fillRect = gridHostEl?.getBoundingClientRect?.() || null;
        filling = true;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        document.addEventListener?.('mousemove', updateFillDrag);
        document.addEventListener?.('mouseup', endFillDrag);
        return true;
    }

    function updateFillDrag(event) {
        if (!filling || !fillSource) return false;
        fillTarget = cellFromPoint(event.clientX, event.clientY, fillRect);
        // The preview is one class toggle; coalesce it so a drag burst does
        // not touch the overlay's class list on every mousemove.
        if (!fillFrame) {
            fillFrame = dragScheduleFrame(() => {
                fillFrame = 0;
                selectionOverlayEl()?.classList.add('is-fill-preview');
            });
        }
        return true;
    }

    function applyFill(source, target) {
        const down = target.row > source.r1;
        const right = target.column > source.c1;
        const up = target.row < source.r0;
        const left = target.column < source.c0;
        if (!down && !right && !up && !left) return 0;
        const positions = [];
        if (down) {
            for (let r = source.r1 + 1; r <= target.row; r += 1) {
                for (let c = source.c0; c <= source.c1; c += 1) positions.push({ row: r, column: c });
            }
        } else if (right) {
            for (let c = source.c1 + 1; c <= target.column; c += 1) {
                for (let r = source.r0; r <= source.r1; r += 1) positions.push({ row: r, column: c });
            }
        } else if (up) {
            for (let r = source.r0 - 1; r >= target.row; r -= 1) {
                for (let c = source.c0; c <= source.c1; c += 1) positions.push({ row: r, column: c });
            }
        } else {
            for (let c = source.c0 - 1; c >= target.column; c -= 1) {
                for (let r = source.r0; r <= source.r1; r += 1) positions.push({ row: r, column: c });
            }
        }
        if (!positions.length || positions.length > 10000) {
            if (positions.length > 10000) window.showToast('Fill is limited to 10,000 cells at a time', 'warning');
            return 0;
        }
        const reversed = up || left;
        const seed = reversed ? [...source.values].reverse() : source.values;
        const direction = down ? 'down' : right ? 'right' : up ? 'up' : 'left';
        const series = buildFillSeries(seed, positions.length, { direction });
        const entries = positions.map((position, index) => ({
            row: position.row,
            column: position.column,
            value: series[index],
        }));
        // Formulas must survive classification (literal mode forces text and
        // numbers only); value fills keep the cheaper literal path.
        const hasFormulas = series.some((value) => typeof value === 'string' && value.startsWith('='));
        void api.applyCellValues(entries, { literal: !hasFormulas });
        api.setStatus(`Filled ${entries.length} cell${entries.length === 1 ? '' : 's'}`, 'success');
        return entries.length;
    }

    function endFillDrag() {
        if (!filling) return false;
        filling = false;
        document.removeEventListener?.('mousemove', updateFillDrag);
        document.removeEventListener?.('mouseup', endFillDrag);
        if (fillFrame) {
            try { dragCancelFrame(fillFrame); } catch (_err) { /* noop */ }
            fillFrame = 0;
        }
        selectionOverlayEl()?.classList.remove('is-fill-preview');
        if (fillSource && fillTarget) applyFill(fillSource, fillTarget);
        fillSource = null;
        fillTarget = null;
        fillRect = null;
        return true;
    }

    function installFillHandle() {
        if (!gridHostEl || gridHostEl.dataset?.fillHandleInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.fillHandleInstalled = '1';
        renderFillHandle();
        gridHostEl.addEventListener?.('mousedown', (event) => {
            if (event.target === fillHandleEl()) beginFillDrag(event);
        });
        // Keyboard parity: the handle is a real tab stop now, and Enter/Space
        // runs the same applyFill state writer the drag path ends in. With no
        // pointer target to drag to, the keyboard target is one row below the
        // selection (the common "fill down" gesture).
        fillHandleEl()?.addEventListener?.('keydown', (keyEvent) => {
            if (!fillKeyActivates(keyEvent.key)) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            const source = buildFillSource();
            const target = fillTargetBelow(source);
            if (!source || !target) return;
            applyFill(source, target);
            // applyCellValues re-renders; re-focus the handle so repeated
            // presses keep working.
            fillHandleEl()?.focus?.();
        });
    }

    installFillHandle();

    // ── Keyboard navigation ────────────────────────────────────────────────
    // The renderer paints to a canvas, so there are no DOM cells to tab into.
    // The grid host itself is the focus target (see surface.js); these helpers
    // keep the workspace's selection model in sync with the keys a spreadsheet
    // user expects. Univer paints from the same state via selectCell().
    const NAV_DIRECTIONS = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
    };

    function cellIsBlank(row, column) {
        const cell = state.cells.get(api.cellKey(row, column));
        if (!cell) return true;
        const blankType = cell.value_type === 'blank' || !cell.value_type;
        return blankType && cell.value == null && !cell.formula;
    }

    /** Ctrl/Cmd+Arrow: jump to the edge of the current data block. */
    function findEdgeCell(row, column, dr, dc) {
        const maxRow = MAX_ROWS - 1;
        const maxColumn = MAX_COLUMNS - 1;
        const inBounds = (r, c) => r >= 0 && r <= maxRow && c >= 0 && c <= maxColumn;
        let r = row;
        let c = column;
        // From inside a run, walk to its far edge. From a blank cell — or a
        // cell that already sits at the edge of a run — skip blanks to the
        // first filled cell in that direction (spreadsheet Ctrl+Arrow).
        const seekingContent = cellIsBlank(r, c)
            || !inBounds(r + dr, c + dc)
            || cellIsBlank(r + dr, c + dc);
        let lastContent = null;
        while (inBounds(r + dr, c + dc)) {
            r += dr;
            c += dc;
            const blank = cellIsBlank(r, c);
            if (seekingContent) {
                if (!blank) {
                    lastContent = { row: r, column: c };
                    break;
                }
            } else {
                if (blank) break;
                lastContent = { row: r, column: c };
            }
        }
        if (lastContent) return lastContent;
        return { row: r, column: c };
    }

    function setSelectionTo(row, column, extend) {
        const maxRow = MAX_ROWS - 1;
        const maxColumn = MAX_COLUMNS - 1;
        const safeRow = clampIndex(row, 0, maxRow);
        const safeColumn = clampIndex(column, 0, maxColumn);
        const anchorRow = state.selectedRange?.startRow ?? state.selectedRow;
        const anchorColumn = state.selectedRange?.startColumn ?? state.selectedColumn;
        if (extend) {
            state.selectedRange = {
                startRow: anchorRow,
                startColumn: anchorColumn,
                endRow: safeRow,
                endColumn: safeColumn,
            };
        } else {
            state.selectedRange = {
                startRow: safeRow,
                startColumn: safeColumn,
                endRow: safeRow,
                endColumn: safeColumn,
            };
        }
        api.selectCell(safeRow, safeColumn);
        renderVirtualRows();
        if (gridHostEl && typeof gridHostEl.setAttribute === 'function') {
            gridHostEl.setAttribute('aria-rowindex', String(safeRow + 1));
            gridHostEl.setAttribute('aria-colindex', String(safeColumn + 1));
        }
        return state.selectedRange;
    }

    function moveSelection(dr, dc, { extend = false } = {}) {
        const baseRow = extend
            ? (state.selectedRange?.endRow ?? state.selectedRow)
            : state.selectedRow;
        const baseColumn = extend
            ? (state.selectedRange?.endColumn ?? state.selectedColumn)
            : state.selectedColumn;
        return setSelectionTo(baseRow + dr, baseColumn + dc, extend);
    }

    function collapseSelection() {
        const anchorRow = state.selectedRange?.startRow ?? state.selectedRow;
        const anchorColumn = state.selectedRange?.startColumn ?? state.selectedColumn;
        return setSelectionTo(anchorRow, anchorColumn, false);
    }

    function handleGridKeydown(event) {
        if (!event || event.altKey) return false;
        const key = String(event.key || '');
        const prevent = () => {
            if (typeof event.preventDefault === 'function') event.preventDefault();
        };
        const shift = Boolean(event.shiftKey);
        // Sheet actions are also reachable from the grid so keyboard users do
        // not have to leave the canvas to reach the sheet strip.
        if ((event.ctrlKey || event.metaKey) && shift && Array.isArray(state.sheets)) {
            const lower = key.toLowerCase();
            const activeSheet = state.sheets.find((sheet) => String(sheet.id) === String(state.activeSheetId));
            if (lower === 'd') {
                prevent();
                void duplicateSheet(activeSheet);
                return true;
            }
            if (lower === 'h') {
                prevent();
                void toggleSheetHidden(activeSheet);
                return true;
            }
        }
        const direction = NAV_DIRECTIONS[key];
        if (direction) {
            prevent();
            if (event.ctrlKey || event.metaKey) {
                const edge = findEdgeCell(state.selectedRow, state.selectedColumn, direction[0], direction[1]);
                setSelectionTo(edge.row, edge.column, shift);
            } else {
                moveSelection(direction[0], direction[1], { extend: shift });
            }
            return true;
        }
        if (key === 'Tab') {
            prevent();
            moveSelection(0, shift ? -1 : 1);
            return true;
        }
        if (key === 'Enter') {
            prevent();
            moveSelection(shift ? -1 : 1, 0);
            return true;
        }
        if (key === 'Home') {
            prevent();
            if (event.ctrlKey || event.metaKey) setSelectionTo(0, state.selectedColumn, shift);
            else setSelectionTo(state.selectedRow, 0, shift);
            return true;
        }
        if (key === 'End') {
            prevent();
            if (event.ctrlKey || event.metaKey) setSelectionTo(MAX_ROWS - 1, state.selectedColumn, shift);
            else setSelectionTo(state.selectedRow, MAX_COLUMNS - 1, shift);
            return true;
        }
        if (key === 'PageDown' || key === 'PageUp') {
            prevent();
            moveSelection(key === 'PageDown' ? 25 : -25, 0, { extend: shift });
            return true;
        }
        if (key === 'Escape') {
            prevent();
            collapseSelection();
            return true;
        }
        if (key === 'F2') {
            prevent();
            const inputEl = root.querySelector('.plexisum-formula-input');
            if (inputEl && typeof inputEl.focus === 'function') {
                inputEl.focus();
                if (typeof inputEl.select === 'function') inputEl.select();
            }
            return true;
        }
        return false;
    }

    function installKeyboardNavigation() {
        if (!gridHostEl || gridHostEl.dataset?.navInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.navInstalled = '1';
        gridHostEl.setAttribute?.('tabindex', '0');
        gridHostEl.addEventListener?.('keydown', (event) => {
            handleGridKeydown(event);
        });
    }

    installKeyboardNavigation();

    Object.assign(api, { setBusy, setStatus, updateRevisionLabel, surfaceConflict, dismissConflict, growGrid, loadViewport, fitBounds, renderColumnHeaderStrip, renderSheetTabs, usedRange, applyConditionalFormats, conditionalRuleMatches, parseFilterColumn, filterDescription, renderLoadMore, mountUniver, unmountUniver, stateToViewport, refreshNamedRanges, evaluateFormulaWithSubstitutions, classifyLiteral, applyCellValues, formulaAtAddress, clampIndex, cellIsBlank, findEdgeCell, setSelectionTo, moveSelection, collapseSelection, handleGridKeydown, installKeyboardNavigation, parseAddressRange, selectRange, jumpToAddress, computeVisibleWindow, a11yRowsEl, renderVirtualRows, installVirtualGrid, loadSheetPrefs, saveSheetPrefs, sheetColor, cycleSheetColor, reorderSheet, duplicateSheet, setSheetHidden, hideSheet, unhideSheet, toggleSheetHidden, openSheetActionsMenu, beginSheetRename, cellFromPoint, beginDragSelection, updateDragSelection, endDragSelection, renderSelectionOverlay, installDragSelection, renderRowHeaderStrip, beginColumnResize, beginRowResize, applyResizeToEngine, applyColumnWidth, applyRowHeight, fillHandleEl, renderFillHandle, beginFillDrag, updateFillDrag, applyFill, endFillDrag, installFillHandle });
}

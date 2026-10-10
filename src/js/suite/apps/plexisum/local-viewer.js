/**
 * Local ``.plexisum`` viewer/editor workspace.
 *
 * Renders a workbook opened from a local file (no server) via
 * ``local-file.js`` and provides a full spreadsheet editing surface: click to
 * select, double-click / Enter / F2 to edit, type-to-replace, keyboard
 * navigation (arrows, Tab, Enter), in-place cell editing persisted back to the
 * in-memory SQLite db, local formula evaluation via the shared client formula
 * runtime, and exporting the edited file (download) or uploading it to
 * PlexiStash.
 */

import { ClientFormulaRuntime, extractRefs, smartDisplayValue } from './client-formulas.js';

const MAX_ROWS = 500;
const MAX_COLUMNS = 52;
// Matches ClientFormulaRuntime's packed numeric key convention (row*16384+col).
const KEY_COLUMNS = 16384;

function columnLabel(index) {
    let label = '';
    let value = index + 1;
    while (value > 0) {
        const remainder = (value - 1) % 26;
        label = String.fromCharCode(65 + remainder) + label;
        value = Math.floor((value - 1) / 26);
    }
    return label;
}

function cellKey(row, column) {
    return row * KEY_COLUMNS + column;
}

function decodeCellKey(key) {
    return { row: Math.floor(key / KEY_COLUMNS), col: key % KEY_COLUMNS };
}

function cellAddress(row, column) {
    return `${columnLabel(column)}${row + 1}`;
}

/** Classify raw input, mirroring the server workspace editor. */
function parseEntry(raw) {
    const text = String(raw ?? '');
    if (text === '') return { clear: true };
    if (text.startsWith('=') && text.length > 1) {
        return { value_type: 'formula', value: text.slice(1) };
    }
    if (text === 'TRUE') return { value_type: 'boolean', value: true };
    if (text === 'FALSE') return { value_type: 'boolean', value: false };
    if (/^-?\d+(\.\d+)?$/.test(text)) {
        return { value_type: 'number', value: Number(text) };
    }
    return { value_type: 'text', value: text };
}

/** The raw (formula-bar) representation of a cell, used to seed editors. */
function rawCellText(cell) {
    if (!cell) return '';
    if (cell.value_type === 'formula') return `=${cell.formula || ''}`;
    if (cell.value == null) return '';
    return typeof cell.value === 'boolean' ? (cell.value ? 'TRUE' : 'FALSE') : String(cell.value);
}

/**
 * Split one TSV row into cells, honoring Excel-style double-quoted cells
 * (quotes around cells containing tabs, doubled quotes inside).
 * @param {string} line
 * @returns {string[]}
 */
export function splitTsvRow(line) {
    const cells = [];
    let current = '';
    let inQuotes = false;
    const source = String(line ?? '');
    for (let i = 0; i < source.length; i += 1) {
        const ch = source[i];
        if (inQuotes) {
            if (ch === '"') {
                if (source[i + 1] === '"') {
                    current += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                current += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === '\t') {
            cells.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    cells.push(current);
    return cells;
}

/**
 * Parse a spreadsheet clipboard payload (TSV: rows on \n, columns on \t)
 * into a 2D grid of strings.
 * @param {string} [text]
 * @returns {string[][]}
 */
export function parseClipboardGrid(text) {
    const value = String(text ?? '');
    if (value === '') return [];
    const rows = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    return rows.map((row) => splitTsvRow(row));
}

/** True when a local workbook carries a real server workbook id to merge into. */
function isLinkedWorkbookId(id) {
    const value = String(id ?? '');
    return value.length > 0 && value !== 'local' && /^\d+$/.test(value);
}

export function mountLocalPlexisum(container, {
    handle,
    filename,
    onUpload,
    onBack,
    onResyncFromServer,
    autoSyncOnce = false,
} = {}) {
    if (!container || !handle) return;

    const state = {
        workbook: handle.workbook,
        sheets: handle.workbook.sheets || [],
        activeSheetId: handle.workbook.sheets?.[0]?.id ?? null,
        cells: new Map(),
        // The range selection is ``anchor`` (start) .. ``selected`` (extent).
        anchor: { row: 0, column: 0 },
        selected: { row: 0, column: 0 },
        dirty: false,
        disposed: false,
        undoStack: [],
        redoStack: [],
        clipboard: '',
        // Snapshot of the copied cells (relative coords) so an internal paste
        // preserves value types, formulas, and styles instead of re-parsing TSV.
        clipboardCells: [],
    };

    const runtime = new ClientFormulaRuntime(state.cells);
    const cellEls = new Map(); // numeric key -> <td>
    let activeEdit = null; // { row, column, editor, done }
    let selectedKeys = new Set(); // numeric keys currently painted .is-selected
    let fillTargetKeys = new Set(); // numeric keys painted .is-fill-target
    let dragState = null; // grid drag-select: { startX, startY, moved }
    let suppressClick = false; // swallow the click after a drag-select
    let fillDrag = null; // { source: bounds, moved } while dragging the handle

    // ── draft auto-save (survive reload) ──────────────────────────────────
    const linkedToServer = isLinkedWorkbookId(handle.workbook.id);
    const draftId = linkedToServer
        ? String(handle.workbook.id)
        : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const draftBaseline = handle.baselineBytes ?? null;
    let saveTimer = null;

    async function autoSave() {
        try {
            const { saveDraft } = await import('./local-drafts.js');
            const bytes = await handle.exportBytes();
            await saveDraft({
                id: draftId,
                title: handle.workbook.title || filename || 'Untitled workbook',
                linked: linkedToServer,
                bytes,
                baseline: linkedToServer ? draftBaseline : null,
            });
        } catch (error) {
            console.warn('[PlexiSum] draft auto-save failed:', error);
        }
    }

    function scheduleAutoSave() {
        if (saveTimer) window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => void autoSave(), 300);
    }

    const onPageHide = () => {
        if (saveTimer) {
            window.clearTimeout(saveTimer);
            saveTimer = null;
            void autoSave();
        }
    };
    if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);

    const root = document.createElement('section');
    root.className = 'plexisum-local-viewer plexisuite-domain-workspace';
    root.setAttribute('aria-label', `${handle.workbook.title || 'Local workbook'} — local file`);
    // Focusable so keyboard navigation (arrows/Tab/Enter) works after a click.
    root.tabIndex = -1;

    // ── toolbar ──────────────────────────────────────────────────────────
    const toolbar = document.createElement('div');
    toolbar.className = 'plexisum-local-toolbar';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary btn-sm';
    back.textContent = '← Back';
    back.addEventListener('click', () => onBack?.());
    const title = document.createElement('strong');
    title.className = 'plexisum-local-title';
    title.textContent = `${handle.workbook.title || 'Untitled workbook'} · local file`;
    const spacer = document.createElement('span');
    spacer.className = 'plexisum-local-spacer';

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'btn btn-secondary btn-sm';
    downloadBtn.textContent = 'Download .plexisum';
    downloadBtn.addEventListener('click', () => void downloadFile());

    toolbar.append(back, title, spacer, downloadBtn);

    // A locally-opened file that still carries its server workbook id can be
    // merged back once the server is reachable again.
    if (linkedToServer) {
        const syncBtn = document.createElement('button');
        syncBtn.type = 'button';
        syncBtn.className = 'btn btn-primary btn-sm';
        syncBtn.textContent = 'Sync to server';
        syncBtn.setAttribute('aria-label', 'Merge local edits back to the server workbook');
        syncBtn.addEventListener('click', () => void syncToServer(syncBtn));
        toolbar.appendChild(syncBtn);
    }

    if (typeof onUpload === 'function') {
        const uploadBtn = document.createElement('button');
        uploadBtn.type = 'button';
        uploadBtn.className = linkedToServer ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm';
        uploadBtn.textContent = 'Upload to PlexiStash';
        uploadBtn.addEventListener('click', () => void onUpload());
        toolbar.appendChild(uploadBtn);
    }
    root.appendChild(toolbar);

    const banner = document.createElement('div');
    banner.className = 'plexisum-local-banner';
    banner.setAttribute('role', 'status');
    root.appendChild(banner);

    // ── formula bar ──────────────────────────────────────────────────────
    const formulaBar = document.createElement('div');
    formulaBar.className = 'plexisum-formula-bar';
    const address = document.createElement('span');
    address.className = 'plexisum-address';
    address.textContent = 'A1';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexisum-formula-input';
    input.setAttribute('aria-label', 'Formula bar');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('placeholder', 'Enter a value or =formula');
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commitCellEdit(
                state.selected.row,
                state.selected.column,
                input.value,
                event.shiftKey ? { dr: -1, dc: 0 } : { dr: 1, dc: 0 },
            );
        } else if (event.key === 'Tab') {
            event.preventDefault();
            commitCellEdit(
                state.selected.row,
                state.selected.column,
                input.value,
                { dr: 0, dc: event.shiftKey ? -1 : 1 },
            );
        } else if (event.key === 'Escape') {
            event.preventDefault();
            selectCell(state.selected.row, state.selected.column);
            input.blur();
        }
    });
    // Commit unsaved formula-bar edits when focus leaves. This runs before a
    // subsequent cell click updates the selection, so it always commits the
    // cell that was being edited.
    input.addEventListener('blur', () => {
        const cell = state.cells.get(cellKey(state.selected.row, state.selected.column));
        if (input.value !== rawCellText(cell)) {
            commitCellEdit(state.selected.row, state.selected.column, input.value, null);
        }
    });
    formulaBar.append(address, input);
    root.appendChild(formulaBar);

    const sheetTabs = document.createElement('div');
    sheetTabs.className = 'plexisum-sheet-tabs';
    root.appendChild(sheetTabs);

    const gridWrap = document.createElement('div');
    gridWrap.className = 'plexisum-local-grid';
    root.appendChild(gridWrap);
    gridWrap.addEventListener('scroll', () => positionFillHandle());

    // Fill-drag handle anchored to the selection's bottom-right corner. It is
    // (re)created inside buildGrid because setting gridWrap.innerHTML destroys
    // any child element attached before the first render.
    let fillHandle = null;
    function ensureFillHandle() {
        if (!fillHandle) {
            fillHandle = document.createElement('div');
            fillHandle.className = 'plexisum-fill-handle';
            fillHandle.setAttribute('aria-hidden', 'true');
            fillHandle.addEventListener('mousedown', (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (activeEdit) finishEdit(true, null);
                fillDrag = { source: rangeBounds(), moved: false };
                document.addEventListener('mousemove', onFillMove);
                document.addEventListener('mouseup', onFillUp);
            });
        }
        gridWrap.appendChild(fillHandle);
    }

    container.innerHTML = '';
    container.appendChild(root);

    // ── data + rendering ─────────────────────────────────────────────────
    function loadSheet() {
        if (!state.activeSheetId) return;
        const vp = handle.getViewport(state.activeSheetId, {
            rowStart: 0,
            rowEnd: MAX_ROWS,
            columnStart: 0,
            columnEnd: MAX_COLUMNS,
        });
        state.cells.clear();
        for (const cell of vp.cells) {
            state.cells.set(cellKey(cell.row, cell.column), cell);
        }
        runtime.indexFormulas();
        const results = runtime.recomputeAll();
        runtime.applyComputed(results);
        renderSheetTabs();
        buildGrid();
        updateDirtyUi();
    }

    function renderSheetTabs() {
        sheetTabs.innerHTML = '';
        for (const sheet of state.sheets) {
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'plexisum-sheet-tab';
            if (String(sheet.id) === String(state.activeSheetId)) {
                tab.classList.add('is-active');
                tab.setAttribute('aria-selected', 'true');
            }
            tab.textContent = sheet.name || 'Sheet';
            tab.addEventListener('click', () => {
                if (activeEdit && !activeEdit.done) finishEdit(true, null);
                state.activeSheetId = sheet.id;
                loadSheet();
            });
            sheetTabs.appendChild(tab);
        }
    }

    function updateDirtyUi() {
        const suffix = state.dirty ? ' · unsaved changes' : '';
        banner.textContent = state.dirty
            ? 'Local edits are stored in this session. Download the .plexisum file to keep them.'
            : 'Opened locally — no server connection. Edits persist to this file on download.';
        title.textContent = `${handle.workbook.title || 'Untitled workbook'} · local file${suffix}`;
    }

    // ── reconnect + merge ──────────────────────────────────────────────────
    let syncing = false;

    function setBanner(message, action) {
        banner.replaceChildren();
        banner.appendChild(document.createTextNode(message));
        if (action) banner.appendChild(action);
    }

    async function syncToServer(syncBtn) {
        if (syncing) return;
        syncing = true;
        if (syncBtn) syncBtn.disabled = true;
        banner.textContent = 'Reconnecting to the server and merging local edits...';
        try {
            const { syncLocalToServer } = await import('./merge.js');
            const result = await syncLocalToServer(handle);
            if (result.synced) {
                if (result.noop) {
                    setBanner('Already in sync — no local edits to merge.');
                    if (typeof window.showToast === 'function') {
                        window.showToast('Already in sync with the server', 'success');
                    }
                } else {
                    state.dirty = false;
                    updateDirtyUi();
                    setBanner(`Merged ${result.applied?.cells ?? 0} cell(s) at revision ${result.revision}.`);
                    if (typeof window.showToast === 'function') {
                        window.showToast('Local edits merged to the server', 'success');
                    }
                    // Edits are now on the server; drop the recoverable draft
                    // and refresh the offline cache so a cold-open of this
                    // workbook reflects the synced revision.
                    try {
                        const { removeDraft } = await import('./local-drafts.js');
                        await removeDraft(draftId);
                    } catch (error) {
                        console.warn('[PlexiSum] draft cleanup failed:', error);
                    }
                    try {
                        const { putCachedWorkbook } = await import('./local-cache.js');
                        await putCachedWorkbook(
                            handle.workbook.id,
                            Number(result.revision) || 0,
                            handle.workbook.title || 'Untitled workbook',
                            await handle.exportBytes(),
                        );
                    } catch (error) {
                        console.warn('[PlexiSum] offline cache refresh after merge failed:', error);
                    }
                }
            } else {
                const message = result.message || 'Could not merge local edits';
                const partial = Number(result.applied?.cells || 0) > 0;
                const action = partial && typeof onResyncFromServer === 'function'
                    ? (() => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'btn btn-secondary btn-sm';
                        button.textContent = 'Re-download server copy';
                        button.setAttribute('aria-label', 'Replace local edits with the current server copy');
                        button.addEventListener('click', () => void onResyncFromServer());
                        return button;
                    })()
                    : null;
                setBanner(
                    partial
                        ? `Merged part of your edits (${result.applied.cells} of your cells) before hitting a conflict: ${message}`
                        : message,
                    action,
                );
                if (typeof window.showToast === 'function') {
                    window.showToast(partial ? `Partial merge — ${message}` : message, 'error');
                }
            }
        } catch (error) {
            setBanner(`Sync failed: ${error.message || 'unknown error'}`);
            if (typeof window.showToast === 'function') {
                window.showToast(`Sync failed: ${error.message || 'unknown error'}`, 'error');
            }
        } finally {
            syncing = false;
            if (syncBtn) syncBtn.disabled = false;
        }
    }

    // Auto-sync when the browser regains connectivity ("once reconnected"):
    // if the file is linked to a server workbook and has uncommitted edits,
    // merge them without waiting for the user to click Sync.
    const onReconnect = () => {
        if (state.dirty && !syncing && !activeEdit && linkedToServer) {
            void syncToServer();
        }
    };
    if (typeof window !== 'undefined') window.addEventListener('online', onReconnect);

    function paintCell(row, column) {
        const td = cellEls.get(cellKey(row, column));
        if (!td) return;
        const cell = state.cells.get(cellKey(row, column));
        td.textContent = cell ? smartDisplayValue(cell) : '';
    }

    function paintAll() {
        for (const [key, td] of cellEls) {
            const cell = state.cells.get(key);
            td.textContent = cell ? smartDisplayValue(cell) : '';
        }
    }

    function buildGrid() {
        activeEdit = null;
        let html = '<table class="plexisum-local-table"><thead><tr><th class="plexisum-local-corner" scope="col"></th>';
        for (let col = 0; col < MAX_COLUMNS; col += 1) {
            html += `<th scope="col">${columnLabel(col)}</th>`;
        }
        html += '</tr></thead><tbody>';
        for (let row = 0; row < MAX_ROWS; row += 1) {
            html += `<tr><th scope="row" class="plexisum-local-row-head">${row + 1}</th>`;
            for (let col = 0; col < MAX_COLUMNS; col += 1) {
                html += `<td data-cell="${cellKey(row, col)}" title="${cellAddress(row, col)}"></td>`;
            }
            html += '</tr>';
        }
        html += '</tbody></table>';
        gridWrap.innerHTML = html;
        ensureFillHandle();
        cellEls.clear();
        gridWrap.querySelectorAll('td[data-cell]').forEach((td) => {
            cellEls.set(Number(td.dataset.cell), td);
        });
        selectedKeys = new Set();
        fillTargetKeys = new Set();
        paintAll();
        selectCell(state.selected.row, state.selected.column);
    }

    /** Normalized bounds (inclusive) of the current anchor..selected range. */
    function rangeBounds() {
        const a = state.anchor;
        const s = state.selected;
        return {
            rowStart: Math.min(a.row, s.row),
            rowEnd: Math.max(a.row, s.row),
            columnStart: Math.min(a.column, s.column),
            columnEnd: Math.max(a.column, s.column),
        };
    }

    /** Diff-paint the .is-selected classes so big ranges stay cheap. */
    function paintSelection() {
        const bounds = rangeBounds();
        const next = new Set();
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                next.add(cellKey(r, c));
            }
        }
        for (const key of selectedKeys) {
            if (!next.has(key)) cellEls.get(key)?.classList.remove('is-selected');
        }
        for (const key of next) {
            if (!selectedKeys.has(key)) cellEls.get(key)?.classList.add('is-selected');
        }
        selectedKeys = next;
        positionFillHandle();
    }

    /** Reposition the fill-drag handle on the selection's bottom-right corner. */
    function positionFillHandle() {
        if (!fillHandle) return;
        const td = cellEls.get(cellKey(state.selected.row, state.selected.column));
        if (!td) return;
        const cellRect = td.getBoundingClientRect();
        const wrapRect = gridWrap.getBoundingClientRect();
        fillHandle.style.left = `${cellRect.right - wrapRect.left - 7}px`;
        fillHandle.style.top = `${cellRect.bottom - wrapRect.top - 7}px`;
    }

    function selectCell(row, column, { extend = false } = {}) {
        const clampedRow = Math.max(0, Math.min(MAX_ROWS - 1, Number(row) || 0));
        const clampedCol = Math.max(0, Math.min(MAX_COLUMNS - 1, Number(column) || 0));
        if (!extend) state.anchor = { row: clampedRow, column: clampedCol };
        state.selected = { row: clampedRow, column: clampedCol };
        address.textContent = cellAddress(clampedRow, clampedCol);
        input.value = rawCellText(state.cells.get(cellKey(clampedRow, clampedCol)));
        paintSelection();
        const td = cellEls.get(cellKey(clampedRow, clampedCol));
        td?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    function moveSelection(dr, dc, { extend = false } = {}) {
        selectCell(state.selected.row + (Number(dr) || 0), state.selected.column + (Number(dc) || 0), { extend });
    }

    /** The cell under the pointer (or the one an event was dispatched on). */
    function cellFromEvent(event) {
        const target = event?.target;
        if (!target || typeof target.closest !== 'function') return null;
        const td = target.closest('td[data-cell]');
        if (!td) return null;
        return decodeCellKey(Number(td.dataset.cell));
    }

    // ── editing ──────────────────────────────────────────────────────────

    function snapshotCell(cell) {
        if (!cell) return null;
        return {
            row: Number(cell.row),
            column: Number(cell.column),
            value_type: cell.value_type || 'blank',
            value: cell.value ?? null,
            formula: cell.formula ?? null,
            style: cell.style ?? null,
        };
    }

    function writeCellToStore(sheetId, row, column, cell) {
        if (cell) {
            handle.setCell(sheetId, { row, column, value: cell.value, formula: cell.formula, style: cell.style });
        } else {
            handle.clearCell(sheetId, row, column);
        }
    }

    /** Register/drop formula dependency edges for one cell transition. */
    function fixFormulaEdges(row, column, beforeCell, afterCell) {
        if (afterCell?.value_type === 'formula') {
            runtime.recalc.registerFormula(row, column, afterCell.formula, extractRefs);
        } else if (beforeCell?.formula) {
            // A formula was overwritten/cleared: drop its stale dependency edges.
            runtime.indexFormulas();
        }
    }

    function recomputeForEdit(row, column, beforeCell, afterCell) {
        const key = cellKey(row, column);
        fixFormulaEdges(row, column, beforeCell, afterCell);
        const results = runtime.recomputeAffected([{ row, col: column }]);
        for (const [resultKey, value] of results) {
            const cell = state.cells.get(resultKey);
            if (cell) cell.computed = value;
        }
        paintCell(row, column);
        for (const resultKey of results.keys()) {
            if (resultKey === key) continue;
            const position = decodeCellKey(resultKey);
            paintCell(position.row, position.col);
        }
    }

    /** Push one undo/redo entry (a single cell or a whole batch). */
    function pushUndo(cells) {
        state.undoStack.push({ cells: cells || [] });
        if (state.undoStack.length > 100) state.undoStack.shift();
        state.redoStack.length = 0;
    }

    function commitCellEdit(row, column, raw, move) {
        const parsed = parseEntry(raw);
        const key = cellKey(row, column);
        const previous = state.cells.get(key);
        const sheetId = state.activeSheetId;

        let nextCell = null;
        if (parsed.clear) {
            handle.clearCell(sheetId, row, column);
            state.cells.delete(key);
        } else if (parsed.value_type === 'formula') {
            nextCell = {
                row, column, value_type: 'formula', value: null, formula: parsed.value,
                // Keep the cell's formatting when its content is replaced.
                style: previous?.style ?? null,
            };
            handle.setCell(sheetId, { row, column, value: null, formula: parsed.value, style: nextCell.style });
            state.cells.set(key, nextCell);
        } else {
            nextCell = {
                row, column, value_type: parsed.value_type, value: parsed.value, formula: null,
                // Keep the cell's formatting when its content is replaced.
                style: previous?.style ?? null,
            };
            handle.setCell(sheetId, { row, column, value: parsed.value, style: nextCell.style });
            state.cells.set(key, nextCell);
        }
        state.dirty = true;
        scheduleAutoSave();
        pushUndo([{ sheetId, row, column, before: snapshotCell(previous), after: snapshotCell(nextCell) }]);

        recomputeForEdit(row, column, previous, nextCell);
        updateDirtyUi();

        if (move) moveSelection(move.dr, move.dc);
        else selectCell(row, column);
    }

    /**
     * Apply a batch of cell writes (paste/fill/undo): store, update the in-memory
     * map, fix formula edges once per cell, then a single incremental recompute.
     * @param {Array<{row: number, column: number, cell: Object|null}>} writes
     * @param {boolean} [recordUndo] - whether to push a single batch undo entry
     */
    function commitWrites(writes, { recordUndo = true } = {}) {
        const sheetId = state.activeSheetId;
        const undoEntries = [];
        const affected = [];
        for (const { row, column, cell } of writes) {
            const key = cellKey(row, column);
            const previous = state.cells.get(key);
            writeCellToStore(sheetId, row, column, cell);
            if (cell) state.cells.set(key, cell);
            else state.cells.delete(key);
            undoEntries.push({ sheetId, row, column, before: snapshotCell(previous), after: snapshotCell(cell) });
            affected.push({ row, col: column, before: previous, after: cell });
            fixFormulaEdges(row, column, previous, cell);
        }
        if (!undoEntries.length) return;
        if (recordUndo) pushUndo(undoEntries);

        const results = runtime.recomputeAffected(affected);
        for (const [resultKey, value] of results) {
            const cell = state.cells.get(resultKey);
            if (cell) cell.computed = value;
        }
        const painted = new Set(undoEntries.map((entry) => cellKey(entry.row, entry.column)));
        for (const key of painted) {
            const position = decodeCellKey(key);
            paintCell(position.row, position.col);
        }
        for (const [resultKey] of results) {
            if (painted.has(resultKey)) continue;
            const position = decodeCellKey(resultKey);
            paintCell(position.row, position.col);
        }
        state.dirty = true;
        scheduleAutoSave();
        updateDirtyUi();
    }

    /** Restore a set of cells to ``before``/``after`` for undo/redo. */
    function restoreCells(cells, field) {
        const writes = [];
        for (const entry of cells) {
            const isActive = String(entry.sheetId) === String(state.activeSheetId);
            if (!isActive) continue;
            const target = entry[field];
            writes.push({
                row: entry.row,
                column: entry.column,
                cell: target ? { ...target, computed: undefined } : null,
            });
        }
        commitWrites(writes, { recordUndo: false });
        if (cells.length) selectCell(cells[0].row, cells[0].column);
    }

    function undo() {
        const entry = state.undoStack.pop();
        if (!entry) return;
        state.redoStack.push(entry);
        const cells = entry.cells || [];
        if (!cells.length) return;
        if (String(cells[0].sheetId) !== String(state.activeSheetId)) {
            state.activeSheetId = cells[0].sheetId;
            loadSheet();
        }
        restoreCells(cells, 'before');
    }

    function redo() {
        const entry = state.redoStack.pop();
        if (!entry) return;
        state.undoStack.push(entry);
        const cells = entry.cells || [];
        if (!cells.length) return;
        if (String(cells[0].sheetId) !== String(state.activeSheetId)) {
            state.activeSheetId = cells[0].sheetId;
            loadSheet();
        }
        restoreCells(cells, 'after');
    }

    function copySelection() {
        const bounds = rangeBounds();
        const rows = [];
        const snapshots = [];
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            const cols = [];
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                const cell = state.cells.get(cellKey(r, c));
                cols.push(rawCellText(cell));
                snapshots.push({
                    row: r - bounds.rowStart,
                    column: c - bounds.columnStart,
                    cell: snapshotCell(cell),
                });
            }
            rows.push(cols.join('\t'));
        }
        state.clipboard = rows.join('\n');
        // Keep the typed snapshots so an internal paste preserves value types,
        // formulas, and styles (external text re-parses via parseEntry).
        state.clipboardCells = snapshots;
        const width = bounds.columnEnd - bounds.columnStart + 1;
        const height = bounds.rowEnd - bounds.rowStart + 1;
        const label = `${width}×${height} cell${width * height === 1 ? '' : 's'}`;
        setBanner(`Copied ${label}.`);
        // The in-app buffer above is set regardless, so an internal paste still
        // works. The system clipboard write goes through the shared helper so a
        // blocked write is reported instead of toasted as a success.
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(
                state.clipboard,
                `Copied ${label}`,
                `Copied ${label} to the in-app clipboard only`,
            );
        } else if (typeof window.showToast === 'function') {
            window.showToast(`Copied ${label}`, 'success');
        }
    }

    async function pasteSelection() {
        let text = state.clipboard;
        if (!text && window.navigator?.clipboard?.readText) {
            try {
                text = await window.navigator.clipboard.readText();
            } catch {
                // Clipboard access blocked — fall back to the empty buffer.
            }
        }
        if (text == null) return;

        const grid = parseClipboardGrid(text);
        if (!grid.length || !grid[0].length) return;
        const bounds = rangeBounds();

        // Internal pastes keep typed snapshots (formulas/styles); external
        // text is re-parsed per cell. Either way the grid tiles to cover the
        // current selection (a 1×1 copy pasted over a range fills it).
        const rows = grid.length;
        const cols = grid[0].length;
        const targetRows = Math.max(rows, bounds.rowEnd - bounds.rowStart + 1);
        const targetCols = Math.max(cols, bounds.columnEnd - bounds.columnStart + 1);
        const writes = [];
        for (let r = 0; r < targetRows; r += 1) {
            for (let c = 0; c < targetCols; c += 1) {
                const row = bounds.rowStart + r;
                const column = bounds.columnStart + c;
                if (row >= MAX_ROWS || column >= MAX_COLUMNS) continue;
                const sourceCell = state.clipboardCells
                    .find((entry) => entry.row === (r % rows) && entry.column === (c % cols))?.cell;
                writes.push({ row, column, sourceText: grid[r % rows][c % cols], sourceCell });
            }
        }
        const resolved = writes.map(({ row, column, sourceText, sourceCell }) => {
            const previous = state.cells.get(cellKey(row, column));
            let cell;
            if (sourceCell) {
                cell = {
                    row,
                    column,
                    value_type: sourceCell.value_type || 'blank',
                    value: sourceCell.value ?? null,
                    formula: sourceCell.formula ?? null,
                    style: sourceCell.style ?? previous?.style ?? null,
                };
            } else {
                const parsed = parseEntry(sourceText);
                // parsed.clear leaves ``cell`` as null (the target is cleared).
                if (parsed.value_type === 'formula') {
                    cell = {
                        row, column, value_type: 'formula', value: null, formula: parsed.value,
                        style: previous?.style ?? null,
                    };
                } else {
                    cell = {
                        row, column, value_type: parsed.value_type, value: parsed.value, formula: null,
                        style: previous?.style ?? null,
                    };
                }
            }
            return { row, column, cell };
        });
        commitWrites(resolved);
        selectCell(bounds.rowStart, bounds.columnStart);
    }

    function startEditing(row, column, initial = null) {
        if (activeEdit && !activeEdit.done) finishEdit(true, null);
        selectCell(row, column);
        const td = cellEls.get(cellKey(row, column));
        if (!td) return;
        const cell = state.cells.get(cellKey(row, column));
        const editor = document.createElement('input');
        editor.type = 'text';
        editor.className = 'plexisum-local-cell-input';
        editor.value = initial != null ? initial : rawCellText(cell);
        td.textContent = '';
        td.appendChild(editor);
        activeEdit = { row, column, editor, done: false };
        if (initial != null) {
            const length = editor.value.length;
            editor.setSelectionRange(length, length);
        } else {
            editor.select();
        }
        editor.focus();
        editor.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                finishEdit(true, event.shiftKey ? { dr: -1, dc: 0 } : { dr: 1, dc: 0 });
            } else if (event.key === 'Tab') {
                event.preventDefault();
                event.stopPropagation();
                finishEdit(true, { dr: 0, dc: event.shiftKey ? -1 : 1 });
            } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                finishEdit(false, null);
            }
        });
        editor.addEventListener('blur', () => {
            if (activeEdit && activeEdit.editor === editor && !activeEdit.done) {
                finishEdit(true, null);
            }
        });
    }

    function finishEdit(commit, move) {
        if (!activeEdit || activeEdit.done) return;
        const { row, column, editor } = activeEdit;
        activeEdit.done = true;
        activeEdit = null;
        if (commit) {
            commitCellEdit(row, column, editor.value, move);
        } else {
            paintCell(row, column); // restores the raw text and removes the editor
            if (move) moveSelection(move.dr, move.dc);
            else selectCell(row, column);
        }
    }

    // ── keyboard navigation (selection moves when not editing) ───────────
    root.addEventListener('keydown', (event) => {
        const target = event.target;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
            || target.tagName === 'SELECT' || target.isContentEditable)) {
            return;
        }
        if (activeEdit) return;
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && !event.altKey) {
            const combo = event.key.toLowerCase();
            if (combo === 'c') { event.preventDefault(); copySelection(); return; }
            if (combo === 'v') { event.preventDefault(); void pasteSelection(); return; }
            if (combo === 'z' && event.shiftKey) { event.preventDefault(); redo(); return; }
            if (combo === 'z') { event.preventDefault(); undo(); return; }
            if (combo === 'y') { event.preventDefault(); redo(); return; }
        }
        const { row, column } = state.selected;
        const key = event.key;
        const extend = event.shiftKey;
        if (key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 0, { extend }); } else if (key === 'ArrowDown') {
            event.preventDefault(); moveSelection(1, 0, { extend });
        } else if (key === 'ArrowLeft') { event.preventDefault(); moveSelection(0, -1, { extend }); } else if (key === 'ArrowRight') {
            event.preventDefault(); moveSelection(0, 1, { extend });
        } else if (key === 'Tab') { event.preventDefault(); moveSelection(0, event.shiftKey ? -1 : 1); } else if (key === 'Enter' || key === 'F2') {
            event.preventDefault(); startEditing(row, column);
        } else if (key === 'Delete' || key === 'Backspace') {
            event.preventDefault(); clearSelection();
        } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault(); startEditing(row, column, key);
        }
    });

    // Clear every cell in the current selection in one undoable batch.
    function clearSelection() {
        const bounds = rangeBounds();
        const writes = [];
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                writes.push({ row: r, column: c, cell: null });
            }
        }
        if (writes.length) commitWrites(writes);
    }

    // Cell selection via event delegation (one listener, not 26k): mousedown
    // starts the range, mousemove extends it while dragging, mouseup finishes
    // it, and the follow-up click is swallowed so it cannot collapse the range.
    gridWrap.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return;
        if (activeEdit) finishEdit(true, null);
        const position = cellFromEvent(event);
        if (!position) return;
        selectCell(position.row, position.col, { extend: event.shiftKey });
        dragState = { startX: event.clientX, startY: event.clientY, moved: false };
        root.focus();
    });
    document.addEventListener('mousemove', (event) => {
        if (!dragState) return;
        const moved = Math.abs(event.clientX - dragState.startX) + Math.abs(event.clientY - dragState.startY) > 3;
        if (!dragState.moved && !moved) return;
        dragState.moved = true;
        const position = cellFromEvent(event);
        if (position) selectCell(position.row, position.col, { extend: true });
    });
    document.addEventListener('mouseup', () => {
        if (!dragState) return;
        suppressClick = dragState.moved;
        dragState = null;
    });
    gridWrap.addEventListener('click', (event) => {
        if (suppressClick) {
            suppressClick = false;
            return;
        }
        const td = event.target.closest('td[data-cell]');
        if (!td) return;
        const { row, col } = decodeCellKey(Number(td.dataset.cell));
        selectCell(row, col);
        root.focus();
    });
    gridWrap.addEventListener('dblclick', (event) => {
        const td = event.target.closest('td[data-cell]');
        if (!td) return;
        const { row, col } = decodeCellKey(Number(td.dataset.cell));
        startEditing(row, col);
    });

    // ── fill drag: replicate the selection into a dragged rectangle ──────
    function fillTargetBounds(source, hovered) {
        return {
            rowStart: source.rowStart,
            columnStart: source.columnStart,
            rowEnd: Math.max(source.rowEnd, Math.min(MAX_ROWS - 1, hovered.row)),
            columnEnd: Math.max(source.columnEnd, Math.min(MAX_COLUMNS - 1, hovered.col)),
        };
    }

    function paintFillTarget(bounds) {
        const next = new Set();
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                next.add(cellKey(r, c));
            }
        }
        for (const key of fillTargetKeys) {
            if (!next.has(key)) cellEls.get(key)?.classList.remove('is-fill-target');
        }
        for (const key of next) {
            if (!fillTargetKeys.has(key)) cellEls.get(key)?.classList.add('is-fill-target');
        }
        fillTargetKeys = next;
    }

    function clearFillTarget() {
        for (const key of fillTargetKeys) {
            cellEls.get(key)?.classList.remove('is-fill-target');
        }
        fillTargetKeys = new Set();
    }

    function applyFill(source, hovered) {
        const bounds = fillTargetBounds(source, hovered);
        const sourceRows = source.rowEnd - source.rowStart + 1;
        const sourceCols = source.columnEnd - source.columnStart + 1;
        const writes = [];
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                // Cells inside the source rectangle are untouched.
                if (r >= source.rowStart && r <= source.rowEnd && c >= source.columnStart && c <= source.columnEnd) {
                    continue;
                }
                const srcRow = source.rowStart + ((r - source.rowStart) % sourceRows);
                const srcCol = source.columnStart + ((c - source.columnStart) % sourceCols);
                const srcCell = state.cells.get(cellKey(srcRow, srcCol));
                let cell = null;
                if (srcCell) {
                    cell = {
                        row: r,
                        column: c,
                        value_type: srcCell.value_type || 'blank',
                        value: srcCell.value ?? null,
                        formula: srcCell.formula ?? null,
                        style: srcCell.style ?? null,
                    };
                }
                writes.push({ row: r, column: c, cell });
            }
        }
        if (writes.length) commitWrites(writes);
    }

    function onFillMove(event) {
        if (!fillDrag) return;
        const position = cellFromEvent(event);
        if (position) paintFillTarget(fillTargetBounds(fillDrag.source, position));
    }

    function onFillUp(event) {
        if (!fillDrag) return;
        const position = cellFromEvent(event);
        const source = fillDrag.source;
        fillDrag = null;
        clearFillTarget();
        document.removeEventListener('mousemove', onFillMove);
        document.removeEventListener('mouseup', onFillUp);
        if (position) applyFill(source, position);
    }

    async function downloadFile() {
        try {
            const bytes = await handle.exportBytes();
            const blob = new Blob([bytes], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename || `${handle.workbook.title || 'workbook'}.plexisum`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            state.dirty = false;
            updateDirtyUi();
        } catch (error) {
            if (typeof window.showToast === 'function') {
                window.showToast(`Could not export file: ${error.message}`, 'error');
            }
        }
    }

    loadSheet();

    // When a linked draft is opened live after reconnecting (e.g. from the
    // launcher's merge prompt), merge the pending edits immediately instead of
    // waiting for the user to click Sync.
    if (autoSyncOnce && linkedToServer) void syncToServer();

    return {
        dispose() {
            state.disposed = true;
            activeEdit = null;
            // Flush any pending draft write immediately so the final keystroke
            // survives navigation (pagehide also covers the unload path). The
            // SQLite handle is closed only after the flush finishes — exportBytes
            // needs the db open to read the edited bytes.
            let flush = Promise.resolve();
            if (saveTimer) {
                window.clearTimeout(saveTimer);
                saveTimer = null;
                flush = autoSave();
            } else if (state.dirty) {
                flush = autoSave();
            }
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', onReconnect);
                window.removeEventListener('pagehide', onPageHide);
            }
            root.remove();
            flush
                .catch(() => {})
                .finally(() => handle.close());
        },
    };
}

export { cellAddress, cellKey, columnLabel, decodeCellKey, parseEntry, rawCellText };
// splitTsvRow / parseClipboardGrid are exported as function declarations above.

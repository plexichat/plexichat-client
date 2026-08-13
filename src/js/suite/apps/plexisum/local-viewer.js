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

/** True when a local workbook carries a real server workbook id to merge into. */
function isLinkedWorkbookId(id) {
    const value = String(id ?? '');
    return value.length > 0 && value !== 'local' && /^\d+$/.test(value);
}

export function mountLocalPlexisum(container, { handle, filename, onUpload, onBack } = {}) {
    if (!container || !handle) return;

    const state = {
        workbook: handle.workbook,
        sheets: handle.workbook.sheets || [],
        activeSheetId: handle.workbook.sheets?.[0]?.id ?? null,
        cells: new Map(),
        selected: { row: 0, column: 0 },
        dirty: false,
        disposed: false,
    };

    const runtime = new ClientFormulaRuntime(state.cells);
    const cellEls = new Map(); // numeric key -> <td>
    let activeEdit = null; // { row, column, editor, done }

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

    const linkedToServer = isLinkedWorkbookId(handle.workbook.id);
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
                    banner.textContent = 'Already in sync — no local edits to merge.';
                    if (typeof window.showToast === 'function') {
                        window.showToast('Already in sync with the server', 'success');
                    }
                } else {
                    state.dirty = false;
                    updateDirtyUi();
                    banner.textContent = `Merged ${result.applied?.cells ?? 0} cell(s) at revision ${result.revision}.`;
                    if (typeof window.showToast === 'function') {
                        window.showToast('Local edits merged to the server', 'success');
                    }
                }
            } else {
                const message = result.message || 'Could not merge local edits';
                banner.textContent = message;
                if (typeof window.showToast === 'function') window.showToast(message, 'error');
            }
        } catch (error) {
            banner.textContent = `Sync failed: ${error.message || 'unknown error'}`;
            if (typeof window.showToast === 'function') {
                window.showToast(`Sync failed: ${error.message || 'unknown error'}`, 'error');
            }
        } finally {
            syncing = false;
            if (syncBtn) syncBtn.disabled = false;
        }
    }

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
        cellEls.clear();
        gridWrap.querySelectorAll('td[data-cell]').forEach((td) => {
            cellEls.set(Number(td.dataset.cell), td);
        });
        paintAll();
        selectCell(state.selected.row, state.selected.column);
    }

    function selectCell(row, column) {
        const clampedRow = Math.max(0, Math.min(MAX_ROWS - 1, Number(row) || 0));
        const clampedCol = Math.max(0, Math.min(MAX_COLUMNS - 1, Number(column) || 0));
        state.selected = { row: clampedRow, column: clampedCol };
        address.textContent = cellAddress(clampedRow, clampedCol);
        input.value = rawCellText(state.cells.get(cellKey(clampedRow, clampedCol)));
        gridWrap.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
        const td = cellEls.get(cellKey(clampedRow, clampedCol));
        td?.classList.add('is-selected');
        td?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    function moveSelection(dr, dc) {
        selectCell(state.selected.row + (Number(dr) || 0), state.selected.column + (Number(dc) || 0));
    }

    // ── editing ──────────────────────────────────────────────────────────
    function commitCellEdit(row, column, raw, move) {
        const parsed = parseEntry(raw);
        const key = cellKey(row, column);
        const previous = state.cells.get(key);

        if (parsed.clear) {
            handle.clearCell(state.activeSheetId, row, column);
            state.cells.delete(key);
        } else if (parsed.value_type === 'formula') {
            handle.setCell(state.activeSheetId, { row, column, value: null, formula: parsed.value });
            state.cells.set(key, { row, column, value_type: 'formula', value: null, formula: parsed.value });
        } else {
            handle.setCell(state.activeSheetId, { row, column, value: parsed.value });
            state.cells.set(key, { row, column, value_type: parsed.value_type, value: parsed.value, formula: null });
        }
        state.dirty = true;

        // Recompute the formula engine against the new cell map. A newly typed
        // formula must be registered first or its own result (and dependents)
        // would never be discovered; a value/clear edit over a cell that held a
        // formula must drop that formula's stale dependency edges.
        if (parsed.value_type === 'formula') {
            runtime.recalc.registerFormula(row, column, parsed.value, extractRefs);
        } else if (previous?.formula) {
            runtime.indexFormulas();
        }
        const results = runtime.recomputeAffected([{ row, col: column }]);
        for (const [resultKey, value] of results) {
            const cell = state.cells.get(resultKey);
            if (cell) cell.computed = value;
        }

        // Incrementally repaint only the edited cell and recomputed formulas
        // (never rebuild the 26k-cell table on a single keystroke commit).
        paintCell(row, column);
        for (const resultKey of results.keys()) {
            if (resultKey === key) continue;
            const position = decodeCellKey(resultKey);
            paintCell(position.row, position.col);
        }
        updateDirtyUi();

        if (move) moveSelection(move.dr, move.dc);
        else selectCell(row, column);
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
        const { row, column } = state.selected;
        const key = event.key;
        if (key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 0); } else if (key === 'ArrowDown') {
            event.preventDefault(); moveSelection(1, 0);
        } else if (key === 'ArrowLeft') { event.preventDefault(); moveSelection(0, -1); } else if (key === 'ArrowRight') {
            event.preventDefault(); moveSelection(0, 1);
        } else if (key === 'Tab') { event.preventDefault(); moveSelection(0, event.shiftKey ? -1 : 1); } else if (key === 'Enter' || key === 'F2') {
            event.preventDefault(); startEditing(row, column);
        } else if (key === 'Delete' || key === 'Backspace') {
            event.preventDefault(); commitCellEdit(row, column, '', null);
        } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault(); startEditing(row, column, key);
        }
    });

    // Cell selection via event delegation (one listener, not 26k).
    gridWrap.addEventListener('click', (event) => {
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

    return {
        dispose() {
            state.disposed = true;
            activeEdit = null;
            root.remove();
            handle.close();
        },
    };
}

export { cellAddress, cellKey, columnLabel, decodeCellKey, parseEntry, rawCellText };

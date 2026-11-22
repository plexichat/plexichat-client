/**
 * Cell editing, undo/redo, clipboard and formula recalculation for the local
 * viewer. Writes go through `handle` (the SQLite-backed file handle) and every
 * mutation is one undoable batch.
 */
import { MAX_ROWS, MAX_COLUMNS, cellKey, decodeCellKey, parseEntry, rawCellText, parseClipboardGrid } from '../sheet-coords.js';
import { extractRefs } from '../client-formulas.js';
export function installEditing(ctx) {
    const { handle, state, runtime, cellEls, api, live } = ctx;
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
        api.fixFormulaEdges(row, column, beforeCell, afterCell);
        const results = runtime.recomputeAffected([{ row, col: column }]);
        for (const [resultKey, value] of results) {
            const cell = state.cells.get(resultKey);
            if (cell) cell.computed = value;
        }
        api.paintCell(row, column);
        for (const resultKey of results.keys()) {
            if (resultKey === key) continue;
            const position = decodeCellKey(resultKey);
            api.paintCell(position.row, position.col);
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
        api.scheduleAutoSave();
        api.pushUndo([{ sheetId, row, column, before: api.snapshotCell(previous), after: api.snapshotCell(nextCell) }]);

        api.recomputeForEdit(row, column, previous, nextCell);
        api.updateDirtyUi();

        if (move) api.moveSelection(move.dr, move.dc);
        else api.selectCell(row, column);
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
            api.writeCellToStore(sheetId, row, column, cell);
            if (cell) state.cells.set(key, cell);
            else state.cells.delete(key);
            undoEntries.push({ sheetId, row, column, before: api.snapshotCell(previous), after: api.snapshotCell(cell) });
            affected.push({ row, col: column, before: previous, after: cell });
            api.fixFormulaEdges(row, column, previous, cell);
        }
        if (!undoEntries.length) return;
        if (recordUndo) api.pushUndo(undoEntries);

        const results = runtime.recomputeAffected(affected);
        for (const [resultKey, value] of results) {
            const cell = state.cells.get(resultKey);
            if (cell) cell.computed = value;
        }
        const painted = new Set(undoEntries.map((entry) => cellKey(entry.row, entry.column)));
        for (const key of painted) {
            const position = decodeCellKey(key);
            api.paintCell(position.row, position.col);
        }
        for (const [resultKey] of results) {
            if (painted.has(resultKey)) continue;
            const position = decodeCellKey(resultKey);
            api.paintCell(position.row, position.col);
        }
        state.dirty = true;
        api.scheduleAutoSave();
        api.updateDirtyUi();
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
        api.commitWrites(writes, { recordUndo: false });
        if (cells.length) api.selectCell(cells[0].row, cells[0].column);
    }

    function undo() {
        const entry = state.undoStack.pop();
        if (!entry) return;
        state.redoStack.push(entry);
        const cells = entry.cells || [];
        if (!cells.length) return;
        if (String(cells[0].sheetId) !== String(state.activeSheetId)) {
            state.activeSheetId = cells[0].sheetId;
            api.loadSheet();
        }
        api.restoreCells(cells, 'before');
    }

    function redo() {
        const entry = state.redoStack.pop();
        if (!entry) return;
        state.undoStack.push(entry);
        const cells = entry.cells || [];
        if (!cells.length) return;
        if (String(cells[0].sheetId) !== String(state.activeSheetId)) {
            state.activeSheetId = cells[0].sheetId;
            api.loadSheet();
        }
        api.restoreCells(cells, 'after');
    }

    function copySelection() {
        const bounds = api.rangeBounds();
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
                    cell: api.snapshotCell(cell),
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
        api.setBanner(`Copied ${label}.`);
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
        const bounds = api.rangeBounds();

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
        api.commitWrites(resolved);
        api.selectCell(bounds.rowStart, bounds.columnStart);
    }

    function startEditing(row, column, initial = null) {
        if (live.activeEdit && !live.activeEdit.done) api.finishEdit(true, null);
        api.selectCell(row, column);
        const td = cellEls.get(cellKey(row, column));
        if (!td) return;
        const cell = state.cells.get(cellKey(row, column));
        const editor = document.createElement('input');
        editor.type = 'text';
        editor.className = 'plexisum-local-cell-input';
        editor.value = initial != null ? initial : rawCellText(cell);
        td.textContent = '';
        td.appendChild(editor);
        live.activeEdit = { row, column, editor, done: false };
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
                api.finishEdit(true, event.shiftKey ? { dr: -1, dc: 0 } : { dr: 1, dc: 0 });
            } else if (event.key === 'Tab') {
                event.preventDefault();
                event.stopPropagation();
                api.finishEdit(true, { dr: 0, dc: event.shiftKey ? -1 : 1 });
            } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                api.finishEdit(false, null);
            }
        });
        editor.addEventListener('blur', () => {
            if (live.activeEdit && live.activeEdit.editor === editor && !live.activeEdit.done) {
                api.finishEdit(true, null);
            }
        });
    }

    function finishEdit(commit, move) {
        if (!live.activeEdit || live.activeEdit.done) return;
    const { row, column, editor } = live.activeEdit;
        live.activeEdit.done = true;
        live.activeEdit = null;
        if (commit) {
            api.commitCellEdit(row, column, editor.value, move);
        } else {
            api.paintCell(row, column); // restores the raw text and removes the editor
            if (move) api.moveSelection(move.dr, move.dc);
            else api.selectCell(row, column);
        }
    }

    // Clear every cell in the current selection in one undoable batch.
    function clearSelection() {
        const bounds = api.rangeBounds();
        const writes = [];
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                writes.push({ row: r, column: c, cell: null });
            }
        }
        if (writes.length) api.commitWrites(writes);
    }
    Object.assign(api, { snapshotCell, writeCellToStore, fixFormulaEdges, recomputeForEdit, pushUndo, commitCellEdit, commitWrites, restoreCells, undo, redo, copySelection, pasteSelection, startEditing, finishEdit, clearSelection });
}
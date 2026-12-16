/**
 * Cell editing, the write-ahead log, formatting, undo/redo and the context
 * menu for the Sum workspace. Every mutation goes through the WAL so a dropped
 * connection cannot strand a half-applied batch.
 */

import { cellAddress, classifyValue, displayValue, newOperationId } from './helpers.js';
import { applySumOperation, getSumWorkbook } from '../../../../api/sum.js';
import { ClientWAL } from '../../../shared/client-wal.js';
import { extractRefs } from '../client-formulas.js';
import { cellInReadOnlyRanges } from '../protection.js';
import { setFormatPressed } from './format-aria.js';
import { syncFormulaActiveDescendant } from './formula-activedescendant.js';
import {
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from '../../../../ui/history-dismiss.js';

/** Shared history-dismiss registry key for the grid context menu. */
const HISTORY_DISMISS_KEY = 'plexisum-context-menu';

/**
 * Clamp a fixed-position context menu so its measured box stays inside the
 * viewport. Pure scalar helper so the geometry is testable without a DOM.
 *
 * openContextMenu() used to guess the menu size (`innerWidth - 180` and
 * `innerHeight - items.length * 34 - 12`), so wide menus (long labels or
 * shortcuts) and tall menus (many items, larger fonts, wrapped labels) clipped
 * at the right/bottom edges. Both axes are now clamped against the element's
 * real measured size with an 8px inset; a cursor position that already fits is
 * left untouched so the common-case placement is unchanged.
 *
 * @param {number} preferredX - Desired left coordinate (event.clientX).
 * @param {number} preferredY - Desired top coordinate (event.clientY).
 * @param {{width:number, height:number}} size - Measured menu size.
 * @param {{width:number, height:number}} viewport - Available viewport size.
 * @param {number} [margin=8] - Minimum inset from each viewport edge.
 * @returns {{left:number, top:number}} Clamped viewport coordinates.
 */
export function clampContextMenuToViewport(preferredX, preferredY, size, viewport, margin = 8) {
    const num = (value) => (Number.isFinite(value) ? value : 0);
    const width = Math.max(0, num(size?.width));
    const height = Math.max(0, num(size?.height));
    const vWidth = num(viewport?.width);
    const vHeight = num(viewport?.height);
    const inset = Math.max(0, num(margin));
    const maxLeft = Math.max(inset, vWidth - width - inset);
    const maxTop = Math.max(inset, vHeight - height - inset);
    return {
        left: Math.min(Math.max(num(preferredX), inset), maxLeft),
        top: Math.min(Math.max(num(preferredY), inset), maxTop),
    };
}

export function installEditing(ctx) {
        const { state, root, undoBtn, redoBtn, boldBtn, italicBtn, underlineBtn, fontSize, textColor, fillColor, api, live, alignLeft, alignCenter, alignRight } = ctx;

    function cellKey(row, column) {
        return row * 16384 + column;
    }

    function parseCellKey(key) {
    return { row: Math.floor(key / 16384), column: key % 16384 };
}

function openContextMenu(event, items) {
    // Reopening replaces the previous menu under the same singleton key, so
    // hold the Back guard across the swap instead of popping/re-pushing its
    // marker entry; registerHistoryDismiss below re-arms the same key.
    closeContextMenu(true, { releaseGuard: false });
    // Remember what had focus before the menu took it. A role="menu" is not
    // in the tab order, so Escape is the documented way out; without handing
    // focus back, removing the focused menuitem drops it to <body>. Captured
    // after closeContextMenu() so a stale menuitem is never the invoker.
    const invoker = document.activeElement;
    const menu = document.createElement('div');
    menu.className = 'plexisum-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Grid actions');
    const buttons = [];
    for (const item of items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        button.textContent = item.label;
        if (item.disabled) button.disabled = true;
        if (item.shortcut) {
            const hint = document.createElement('span');
            hint.className = 'plexisum-context-shortcut';
            hint.textContent = item.shortcut;
            button.appendChild(hint);
        }
        button.addEventListener('click', () => {
            // Hide first, but hold the Back guard while the action runs,
            // then release it in a finally: a synchronous navigation in
            // item.action() pushes its route entry above the marker, so
            // the guard leaves the marker alone instead of popping back
            // over it (the app-picker / export-dropdown pattern), and a
            // throwing action cannot strand the guard. If the action
            // reopened a menu, that menu owns the guard now.
            closeContextMenu(true, { releaseGuard: false });
            try {
                item.action();
            } finally {
                if (!live.contextMenu) unregisterHistoryDismiss(HISTORY_DISMISS_KEY);
            }
        });
        menu.appendChild(button);
        buttons.push(button);
    }
    document.body.appendChild(menu);
    // Measure after attachment: the menu has no layout box until it is in the
    // document. Clamp both axes against its real size so wide/tall menus never
    // clip at the viewport edges, while a cursor position that already fits is
    // preserved verbatim.
    const position = clampContextMenuToViewport(
        event.clientX,
        event.clientY,
        { width: menu.offsetWidth, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
    );
    menu.style.left = `${position.left}px`;
    menu.style.top = `${position.top}px`;
    const enabled = buttons.filter((button) => !button.disabled);
    const focusAt = (index) => {
        if (!enabled.length) return;
        enabled[(index + enabled.length) % enabled.length].focus();
    };
    focusAt(0);
    menu.addEventListener('keydown', (keyEvent) => {
        const current = enabled.indexOf(document.activeElement);
        if (keyEvent.key === 'ArrowDown') { keyEvent.preventDefault(); focusAt(current + 1); }
        else if (keyEvent.key === 'ArrowUp') { keyEvent.preventDefault(); focusAt(current - 1); }
        else if (keyEvent.key === 'Home') { keyEvent.preventDefault(); focusAt(0); }
        else if (keyEvent.key === 'End') { keyEvent.preventDefault(); focusAt(enabled.length - 1); }
        else if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
            keyEvent.preventDefault();
            if (document.activeElement) document.activeElement.click();
        } else if (keyEvent.key === 'Escape') {
            keyEvent.preventDefault();
            closeContextMenu();
        }
    });
    const dismiss = (clickEvent) => {
        if (menu.contains(clickEvent.target)) return;
        // Outside click / blur: honour the user's new target instead of
        // yanking focus back to the invoking cell.
        closeContextMenu(false);
    };
    live.contextMenu = menu;
    live.contextMenuInvoker = invoker;
    live.contextMenuDismiss = dismiss;
    setTimeout(() => document.addEventListener('mousedown', dismiss, true), 0);
    window.addEventListener('blur', dismiss);
    // Arm the Back guard on reveal: Back closes the menu (focus returns to
    // the invoker like Escape, via closeContextMenu(true)) instead of
    // replaying the suite hash route underneath it. The closeContextMenu()
    // funnel unregisters on every ordinary close path.
    registerHistoryDismiss(HISTORY_DISMISS_KEY, () => closeContextMenu(true));
}

function closeContextMenu(restoreFocus = true, { releaseGuard = true } = {}) {
    // Every ordinary close path funnels through here (Escape, outside
    // click/blur, menuitem activation, Back dismissal): drop the Back
    // guard so its marker entry is popped without replaying navigation.
    // On a Back dismissal the guard has already cleared the registry, so
    // unregistering is a no-op there. Reopen and menuitem-pick paths pass
    // releaseGuard:false and release after their work completes.
    if (releaseGuard) unregisterHistoryDismiss(HISTORY_DISMISS_KEY);
    const menu = live.contextMenu || document.querySelector('.plexisum-context-menu');
    if (menu) menu.remove();
    const invoker = live.contextMenuInvoker;
    live.contextMenu = null;
    live.contextMenuInvoker = null;
    if (live.contextMenuDismiss) {
        document.removeEventListener('mousedown', live.contextMenuDismiss, true);
        window.removeEventListener('blur', live.contextMenuDismiss);
        live.contextMenuDismiss = null;
    }
    // Escape and menuitem activation remove the focused menuitem from the
    // DOM; hand focus back to the invoking cell so keyboard and screen-reader
    // users are not stranded on <body>. Outside-click / blur passes false.
    if (restoreFocus && invoker && invoker.isConnected !== false && typeof invoker.focus === 'function') {
        invoker.focus();
    }
}

function selectCell(row, column) {
    state.selectedRow = row;
    state.selectedColumn = column;
    const addressEl = root.querySelector('.plexisum-address');
    if (addressEl) addressEl.textContent = cellAddress(row, column);
    const nameBox = root.querySelector('.plexisum-name-box');
    if (nameBox && document.activeElement !== nameBox) nameBox.value = cellAddress(row, column);
    const cellData = state.cells.get(api.cellKey(row, column));
    const inputEl = root.querySelector('.plexisum-formula-input');
    if (inputEl) inputEl.value = displayValue(cellData);
    api.syncFormatButtons();
}

function cancelEdit() {
    const cellData = state.cells.get(api.cellKey(state.selectedRow, state.selectedColumn));
    const inputEl = root.querySelector('.plexisum-formula-input');
    if (inputEl) inputEl.value = displayValue(cellData);
    api.selectCell(state.selectedRow, state.selectedColumn);
}

function commitFormulaInput() {
    const inputEl = root.querySelector('.plexisum-formula-input');
    const raw = inputEl ? inputEl.value : '';
    if (raw === displayValue(state.cells.get(api.cellKey(state.selectedRow, state.selectedColumn)))) {
        api.selectCell(state.selectedRow, state.selectedColumn);
        return;
    }
    void api.commitCell(state.selectedRow, state.selectedColumn, raw);
}

async function commitCell(row, column, raw) {
    if (!state.canEdit) {
        window.showToast('This workbook is view-only', 'warning');
        return;
    }
    const parsed = classifyValue(raw);
    const previous = state.cells.get(api.cellKey(row, column)) || {};
    const nextCell = {
        value_type: parsed.value_type,
        value: parsed.value,
        formula: parsed.value_type === 'formula' ? parsed.value : null,
        style: previous.style || null,
        revision: state.revision,
    };
    // Optimistic local echo: paint the edit immediately, then queue the
    // idempotent operation for the debounced flush below. The flush uses
    // the SAME operation_id, so a retry or redelivery stays idempotent.
    state.cells.set(api.cellKey(row, column), nextCell);
    // Client-side formula evaluation: compute the formula locally (and any
    // dependents) so the grid shows the result instantly without waiting
    // for the server round-trip. The server still persists the formula.
    if (parsed.value_type === 'formula') {
        state.formulaRuntime.recalc.registerFormula(row, column, parsed.value, extractRefs);
        const results = state.formulaRuntime.recomputeAffected([{ row, column }]);
        for (const [key, value] of results) {
            const cell = state.cells.get(key);
            if (cell) cell.computed = value;
        }
    } else {
        // A value edit can invalidate formulas that referenced the old
        // value; recompute just the dependents. Only a full re-index
        // when the cell previously held a formula (its old dependency
        // edges must be dropped); plain value edits leave the
        // dependency graph untouched, so re-indexing the whole sheet
        // on every keystroke would be O(n) work for a no-op.
        if (previous.formula) {
            state.formulaRuntime.indexFormulas();
        }
        const results = state.formulaRuntime.recomputeAffected([{ row, column }]);
        for (const [key, value] of results) {
            const cell = state.cells.get(key);
            if (cell) cell.computed = value;
        }
    }
    if (state.univerHandle) {
        state.univerHandle.setViewport({ cells: [{ row, column, ...nextCell }] });
    }
    api.selectCell(row, column);
    const payload = {
        operation_id: newOperationId(),
        operation_type: 'set_cell',
        base_revision: state.revision,
        cells: [{
            row,
            column,
            value_type: parsed.value_type,
            value: parsed.value,
            formula: parsed.value_type === 'formula' ? parsed.value : null,
            style: previous.style || null,
        }],
    };
    api.pushUndo(
        'set_cell',
        [api.cellEntry(row, column, nextCell)],
        [api.cellEntry(row, column, previous)],
    );
    api.enqueueCellOp(payload);
    // Formulas are now computed client-side, so there is no need to block
    // on a server round-trip to display the result. The flush still
    // persists the formula text in the background.
    if (parsed.value_type === 'formula') {
        void api.flushPendingOps();
    }
}

function currentCellStyle() {
    const cellData = state.cells.get(
        api.cellKey(state.selectedRow, state.selectedColumn),
    );
    return cellData?.style || {};
}

async function applyFormat(stylePatch) {
    if (state.busy || !state.canEdit) return;
    const row = state.selectedRow;
    const column = state.selectedColumn;
    const previous = state.cells.get(api.cellKey(row, column)) || {};
    const merged = { ...api.currentCellStyle(), ...stylePatch };
    const nextCell = { ...previous, style: merged, revision: state.revision };
    // Optimistic echo for the format toggle, then debounced flush. In
    // Univer mode the style is painted into the engine as the cell's `s`
    // key so bold/italic/color/fill/alignment apply to the canvas.
    state.cells.set(api.cellKey(row, column), nextCell);
    // Keep the formula runtime's numeric-keyed shadow index in sync:
    // the cell object was replaced (spread) even though only the style
    // changed, so the fast resolver must see the new object.
    state.formulaRuntime.syncCells([{ row, column }]);
    if (state.univerHandle) {
        state.univerHandle.setViewport({ cells: [{ row, column, ...nextCell }] });
    }
    api.selectCell(row, column);
    api.syncFormatButtons(merged);
    const payload = {
        operation_id: newOperationId(),
        operation_type: 'set_format',
        base_revision: state.revision,
        cells: [{ row, column, style: merged }],
    };
    api.pushUndo(
        'set_format',
        [api.cellEntry(row, column, nextCell)],
        [api.cellEntry(row, column, previous)],
    );
    api.enqueueCellOp(payload);
}

async function applyFormatRange(stylePatch) {
    if (state.busy || !state.canEdit) return;
    const { startRow, startColumn, endRow, endColumn } = state.selectedRange;
    const r0 = Math.min(startRow, endRow);
    const r1 = Math.max(startRow, endRow);
    const c0 = Math.min(startColumn, endColumn);
    const c1 = Math.max(startColumn, endColumn);
    const cellCount = (r1 - r0 + 1) * (c1 - c0 + 1);
    // Bound a single style application so an accidental full-column
    // selection can't generate a million-cell op.
    if (cellCount > 10000) {
        window.showToast('Select a smaller range (max 10,000 cells) to apply a style preset.', 'warning');
        return;
    }
    const changes = [];
    const forward = [];
    const inverse = [];
    for (let r = r0; r <= r1; r += 1) {
        for (let c = c0; c <= c1; c += 1) {
            if (api.isProtectedCell(r, c)) continue;
            const previous = state.cells.get(api.cellKey(r, c)) || {};
            const merged = { ...(previous.style || {}), ...stylePatch };
            const nextCell = { ...previous, style: merged, revision: state.revision };
            state.cells.set(api.cellKey(r, c), nextCell);
            changes.push({ row: r, column: c });
            forward.push(api.cellEntry(r, c, nextCell));
            inverse.push(api.cellEntry(r, c, previous));
        }
    }
    if (!changes.length) return;
    state.formulaRuntime.syncCells(changes);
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
        operation_type: 'set_format',
        base_revision: state.revision,
        cells: changes.map(({ row, column }) => ({
            row,
            column,
            style: state.cells.get(api.cellKey(row, column)).style,
        })),
    };
    api.pushUndo('set_format', forward, inverse);
    api.enqueueCellOp(payload);
}

function syncFormatButtons(style) {
    const current = style || api.currentCellStyle();
    const bold = Boolean(current.bold);
    const italic = Boolean(current.italic);
    const underline = Boolean(current.underline);
    boldBtn.classList.toggle('is-active', bold);
    italicBtn.classList.toggle('is-active', italic);
    underlineBtn.classList.toggle('is-active', underline);
    setFormatPressed(boldBtn, bold);
    setFormatPressed(italicBtn, italic);
    setFormatPressed(underlineBtn, underline);
    if (current.fontSize) fontSize.value = String(current.fontSize);
    if (current.color) textColor.value = current.color;
    if (current.fill?.color) fillColor.value = current.fill.color;
    [alignLeft, alignCenter, alignRight].forEach((button) => {
        const selected = button.dataset.align === (current.align || 'left');
        button.classList.toggle('is-active', selected);
        setFormatPressed(button, selected);
    });
}

function isProtectedCell(row, column) {
    return cellInReadOnlyRanges(row, column, state.readOnlyRanges);
}

function cellEntry(row, column, cell) {
    return {
        row,
        column,
        value_type: cell?.value_type || 'blank',
        value: cell?.value ?? null,
        formula: cell?.formula || null,
        style: cell?.style || null,
        // Keep the server-computed formula value so undo/redo paints in
        // Univer mode can render the computed result instead of the raw
        // formula text (the engine has no formula worker).
        computed: cell?.computed ?? null,
    };
}

async function openWal() {
    if (live.wal) return live.wal;
    live.wal = new ClientWAL(state.workbookId);
    await live.wal.open();
    return live.wal;
}

async function appendWal(payload) {
    try {
        const store = await api.openWal();
        await store.appendOp({ ...payload, sheet_id: state.activeSheetId });
    } catch (error) {
        // Best-effort: a WAL write failure must never block an edit.
        console.warn('[PlexiSum] WAL append failed:', error);
    }
}

async function removeWal(operationId) {
    if (!live.wal) return;
    try {
        await live.wal.removeOp(operationId);
    } catch (error) {
        console.warn('[PlexiSum] WAL remove failed:', error);
    }
}

function enqueueCellOp(payload) {
    if (state.disposed) return;
    state.pendingOps.push(payload);
    void api.appendWal(payload);
    api.scheduleFlush();
}

function scheduleFlush() {
    if (state.pendingTimer) window.clearTimeout(state.pendingTimer);
    state.pendingTimer = window.setTimeout(() => void api.flushPendingOps(), 450);
}

async function flushPendingOps() {
    if (state.pendingTimer) {
        window.clearTimeout(state.pendingTimer);
        state.pendingTimer = null;
    }
    // A flush is already draining the queue (the loop re-checks
    // pendingOps.length, so ops enqueued since it started are included).
    // Await its REAL outcome instead of optimistically reporting success,
    // so an undo whose op fails in that run can still restore its stacks.
    if (state.pendingFlushing && state.flushPromise) {
        try {
            return await state.flushPromise;
        } catch {
            return false;
        }
    }
    // Resolves true when every queued op was persisted (or there was
    // nothing to flush); callers like undo/redo restore their stacks and
    // repaint from the server when it resolves false.
    if (state.pendingFlushing || !state.pendingOps.length) return true;
    state.pendingFlushing = true;
    const count = state.pendingOps.length;
    api.setBusy(true, `Saving ${count} cell${count === 1 ? '' : 's'}...`);
    const run = async () => {
        try {
            while (state.pendingOps.length && !state.disposed) {
                const payload = state.pendingOps[0];
                let result = await applySumOperation(
                    state.workbookId,
                    state.activeSheetId,
                    payload,
                );
                if (result?.error && result.error.code === 409) {
                    // Another writer advanced the revision while we typed;
                    // refetch and re-apply this op once. The operation_id
                    // is stable, so idempotency is preserved server-side.
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        payload.base_revision = state.revision;
                        result = await applySumOperation(
                            state.workbookId,
                            state.activeSheetId,
                            payload,
                        );
                    }
                }
                if (result?.error) {
                    state.pendingOps.length = 0;
                    api.setStatus(result.error.message || 'Could not save cell', 'error');
                    window.showToast(`Could not save cell: ${result.error.message || 'request failed'}`, 'error');
                    // A write conflict (409) means another editor advanced
                    // the revision while we typed: the optimistic paint was
                    // reverted, so surface it and offer the server copy.
                    if (Number(result.error.code) === 409) {
                        api.surfaceConflict(
                            'Another editor changed this workbook, so your unsaved edits could not be saved and were reverted. Reload the server copy to continue.',
                        );
                    }
                    // The optimistic paint may now disagree with the server.
                    void api.loadViewport();
                    return false;
                }
                state.pendingOps.shift();
                void api.removeWal(payload.operation_id);
                state.revision = Number(result.revision) || state.revision + 1;
                api.broadcastSumOp(
                    payload.operation_id,
                    payload.operation_type,
                    payload.base_revision,
                    payload.cells,
                );
            }
            api.updateRevisionLabel();
            api.setStatus(
                `Saved ${count} cell${count === 1 ? '' : 's'} at revision ${state.revision}`,
                'success',
            );
            return true;
        } finally {
            api.setBusy(false);
            state.pendingFlushing = false;
        }
    };
    state.flushPromise = run();
    try {
        return await state.flushPromise;
    } finally {
        state.flushPromise = null;
    }
}

function pushUndo(operationType, forwardCells, inverseCells) {
    if (!state.canEdit) return;
    state.undoStack.push({ operation_type: operationType, forward: forwardCells, inverse: inverseCells });
    if (state.undoStack.length > 100) state.undoStack.shift();
    state.redoStack.length = 0;
    api.updateUndoRedoButtons();
}

function updateUndoRedoButtons() {
    undoBtn.disabled = !state.undoStack.length;
    redoBtn.disabled = !state.redoStack.length;
}

function applyCellsLocally(cells) {
    for (const cell of cells) {
        state.cells.set(api.cellKey(cell.row, cell.column), {
            value_type: cell.value_type || 'blank',
            value: cell.value,
            formula: cell.formula || null,
            computed: cell.computed ?? null,
            style: cell.style || null,
            revision: state.revision,
        });
    }
    // Keep the formula runtime's numeric-keyed shadow index in sync so
    // range aggregates see the undo/redo state (objects were replaced).
    state.formulaRuntime.syncCells(cells);
    // The canvas owns the grid surface, so paint the undo/redo delta into
    // the engine directly (the DOM re-render is a no-op). The server still
    // persists it via the pending flush.
    if (state.univerHandle) {
        state.univerHandle.setViewport({ cells });
        return;
    }
    api.selectCell(state.selectedRow, state.selectedColumn);
}

async function undoLastEdit() {
    const entry = state.undoStack.pop();
    if (!entry) return;
    api.updateUndoRedoButtons();
    state.redoStack.push(entry);
    api.applyCellsLocally(entry.inverse);
    api.enqueueCellOp({
        operation_id: newOperationId(),
        operation_type: entry.operation_type,
        base_revision: state.revision,
        cells: entry.inverse,
    });
    // The server is the history authority. If the inverse op was rejected
    // (a 409 that survived the single retry, or a network failure), undo
    // the local stack movement and repaint from the authoritative
    // viewport so the grid never claims an undo the server did not
    // persist. The operation_id is stable, so a later retry stays
    // idempotent. Restore by identity: a concurrent undo/redo may have
    // moved the stacks while the flush ran, and a blind pop() could then
    // remove the wrong entry.
    if (!(await api.flushPendingOps())) {
        if (state.redoStack[state.redoStack.length - 1] === entry) {
            state.redoStack.pop();
            state.undoStack.push(entry);
        }
        api.updateUndoRedoButtons();
        void api.loadViewport();
    }
}

async function redoLastEdit() {
    const entry = state.redoStack.pop();
    if (!entry) return;
    api.updateUndoRedoButtons();
    state.undoStack.push(entry);
    api.applyCellsLocally(entry.forward);
    api.enqueueCellOp({
        operation_id: newOperationId(),
        operation_type: entry.operation_type,
        base_revision: state.revision,
        cells: entry.forward,
    });
    if (!(await api.flushPendingOps())) {
        if (state.undoStack[state.undoStack.length - 1] === entry) {
            state.undoStack.pop();
            state.redoStack.push(entry);
        }
        api.updateUndoRedoButtons();
        void api.loadViewport();
    }
}

    // ── Formula bar autocomplete ────────────────────────────────────────────
    // Suggestions come from the formula engine itself (its function registry
    // plus the workbook's named ranges), so the picker can never drift from
    // the functions that actually evaluate.
    let suggestState = null;

    function formulaInputEl() {
        return root.querySelector('.plexisum-formula-input');
    }

    function formulaTokenAt(text, caret) {
        const before = String(text).slice(0, caret);
        const match = /([A-Za-z_][A-Za-z0-9_.]*)$/.exec(before);
        if (!match) return null;
        return { start: caret - match[1].length, end: caret, prefix: match[1] };
    }

    function formulaNames() {
        const engine = state.formulaRuntime?.engine;
        const functions = engine?.functionRegistry
            ? Array.from(engine.functionRegistry.keys()).map((name) => String(name).toUpperCase())
            : [];
        const names = new Set(functions);
        const ranges = Object.keys(engine?.namedRanges || {}).map((name) => String(name).toUpperCase());
        return { functions: Array.from(names).sort(), ranges: ranges.sort() };
    }

    function formulaSuggestions(text, caret) {
        const value = String(text ?? '');
        if (!value.trimStart().startsWith('=')) return { matches: [], token: null };
        const token = formulaTokenAt(value, caret);
        if (!token || !token.prefix) return { matches: [], token: null };
        const prefix = token.prefix.toUpperCase();
        const { functions, ranges } = formulaNames();
        const functionNames = functions
.filter((name) => name.startsWith(prefix) && name !== prefix);
const rangeNames = ranges
.filter((name) => name.startsWith(prefix) && name !== prefix);
const matches = [
...functionNames.slice(0, 8).map((name) => ({ name, kind: 'function' })),
...rangeNames.slice(0, 4).map((name) => ({ name, kind: 'range' })),
];
return { matches, token, total: functionNames.length + rangeNames.length };
    }

    function closeFormulaSuggestions() {
        if (suggestState?.element?.remove) suggestState.element.remove();
        suggestState = null;
        const input = formulaInputEl();
        if (input) {
            // The popup is removed on close, so collapse the combobox and drop
            // both references into it; leaving aria-controls/activedescendant
            // pointing at a detached listbox announces stale state.
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-controls');
            input.removeAttribute('aria-activedescendant');
        }
    }

    function renderFormulaSuggestions(result) {
        closeFormulaSuggestions();
        if (!result.matches.length) return;
        const bar = root.querySelector('.plexisum-formula-bar');
        if (!bar) return;
        const list = document.createElement('div');
        list.className = 'plexisum-formula-suggest';
        // A stable id gives the always-present formula-bar combobox a target
        // for aria-controls while the popup is open.
        list.id = 'plexisum-formula-suggest';
        list.setAttribute('role', 'listbox');
        list.setAttribute('aria-label', 'Formula suggestions');
        const totalMatches = Number(result.total) || result.matches.length;
result.matches.forEach((match, index) => {
const option = document.createElement('div');
option.className = 'plexisum-formula-suggest-item';
option.setAttribute('role', 'option');
option.setAttribute('aria-setsize', String(totalMatches));
option.setAttribute('aria-posinset', String(index + 1));
            option.id = `plexisum-formula-suggest-${index}`;
            option.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
            option.textContent = match.kind === 'function' ? `${match.name}()` : match.name;
            option.addEventListener('mousedown', (event) => event.preventDefault());
            option.addEventListener('click', () => applyFormulaSuggestion(index));
            list.appendChild(option);
        });
        bar.appendChild(list);
        suggestState = { ...result, active: 0, element: list };
        const input = formulaInputEl();
        if (input) {
            // Focus stays in the formula bar while suggestions are open, so it
            // owns the combobox role and drives the listbox it just rendered.
            input.setAttribute('role', 'combobox');
            input.setAttribute('aria-autocomplete', 'list');
            input.setAttribute('aria-expanded', 'true');
            input.setAttribute('aria-controls', list.id);
            syncFormulaActiveDescendant(input, list, 0);
        }
    }

    function updateActiveSuggestion(next) {
        if (!suggestState) return;
        const count = suggestState.matches.length;
        suggestState.active = (next + count) % count;
        Array.from(suggestState.element.querySelectorAll('[role="option"]')).forEach((option, index) => {
            option.setAttribute('aria-selected', index === suggestState.active ? 'true' : 'false');
        });
        const input = formulaInputEl();
        if (input) syncFormulaActiveDescendant(input, suggestState.element, suggestState.active);
    }

    function applyFormulaSuggestion(index) {
        if (!suggestState) return false;
        const match = suggestState.matches[index];
        const token = suggestState.token;
        const input = formulaInputEl();
        if (!match || !token || !input) return false;
        const insertion = match.kind === 'function' ? `${match.name}(` : match.name;
        input.value = input.value.slice(0, token.start) + insertion + input.value.slice(token.end);
        const caret = token.start + insertion.length;
        if (typeof input.setSelectionRange === 'function') input.setSelectionRange(caret, caret);
        closeFormulaSuggestions();
        if (typeof input.focus === 'function') input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
    }

    function acceptFormulaSuggestion() {
        return suggestState ? applyFormulaSuggestion(suggestState.active) : false;
    }

    function formulaSuggestionOpen() {
        return Boolean(suggestState);
    }

    function handleFormulaInput() {
        const input = formulaInputEl();
        if (!input) return;
        const caret = Number.isFinite(input.selectionStart) ? input.selectionStart : input.value.length;
        renderFormulaSuggestions(formulaSuggestions(input.value, caret));
    }

    function handleFormulaKeydown(event) {
        if (!suggestState) return false;
        const key = event.key;
        if (key === 'ArrowDown') { updateActiveSuggestion(suggestState.active + 1); return true; }
        if (key === 'ArrowUp') { updateActiveSuggestion(suggestState.active - 1); return true; }
        if (key === 'Enter' || key === 'Tab') return applyFormulaSuggestion(suggestState.active);
        if (key === 'Escape') { closeFormulaSuggestions(); return true; }
        return false;
    }

    function installFormulaAutocomplete() {
        const input = formulaInputEl();
        if (!input || input.dataset?.autocompleteInstalled === '1') return;
        if (input.dataset) input.dataset.autocompleteInstalled = '1';
        // The formula bar is an autocomplete combobox for its whole lifetime,
        // not only while a suggestion popup is visible.
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.addEventListener('input', handleFormulaInput);
        const bar = root.querySelector('.plexisum-formula-bar');
        if (bar) {
            // Capture on the bar so suggestion navigation wins over the
            // formula bar's Enter/Tab commit handler installed in surface.js.
            bar.addEventListener('keydown', (event) => {
                if (event.target !== input) return;
                if (handleFormulaKeydown(event)) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            }, true);
        }
        input.addEventListener('blur', () => window.setTimeout(closeFormulaSuggestions, 150));
    }

    installFormulaAutocomplete();

    // ── Cell context menu: clipboard, structure and formatting ──────────────
    function selectedBounds() {
        const range = state.selectedRange || {
            startRow: state.selectedRow, startColumn: state.selectedColumn,
            endRow: state.selectedRow, endColumn: state.selectedColumn,
        };
        return {
            r0: Math.min(range.startRow, range.endRow),
            r1: Math.max(range.startRow, range.endRow),
            c0: Math.min(range.startColumn, range.endColumn),
            c1: Math.max(range.startColumn, range.endColumn),
        };
    }

    function cellClipboardText(cell) {
        if (!cell) return '';
        const value = cell.value_type === 'formula'
            ? (cell.computed ?? (cell.formula ? `=${cell.formula}` : ''))
            : cell.value;
        return value == null ? '' : String(value);
    }

    function copySelection() {
        const { r0, r1, c0, c1 } = selectedBounds();
        const rows = [];
        for (let r = r0; r <= r1; r += 1) {
            const cells = [];
            for (let c = c0; c <= c1; c += 1) {
                cells.push(cellClipboardText(state.cells.get(api.cellKey(r, c))));
            }
            rows.push(cells.join('\t'));
        }
        state.clipboard = rows.join('\n');
        api.setStatus?.(`Copied ${(r1 - r0 + 1) * (c1 - c0 + 1)} cells`, 'success');
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(state.clipboard, 'Copied selection', 'Copied to the in-app clipboard only');
        }
        return state.clipboard;
    }

    function clearSelectionValues() {
        const { r0, r1, c0, c1 } = selectedBounds();
        const entries = [];
        for (let r = r0; r <= r1; r += 1) {
            for (let c = c0; c <= c1; c += 1) entries.push({ row: r, column: c, value: '' });
        }
        if (!entries.length) return 0;
        api.applyCellValues(entries, { literal: true });
        return entries.length;
    }

    function cutSelection() {
        const text = copySelection();
        clearSelectionValues();
        return text;
    }

    function pasteSelection(text) {
        const source = String(text ?? state.clipboard ?? '');
        if (!source) return 0;
        const grid = source.split('\n').map((row) => row.replace(/\r$/, '').split('\t'));
        const { r0, c0 } = selectedBounds();
        const entries = [];
        for (let r = 0; r < grid.length; r += 1) {
            for (let c = 0; c < grid[r].length; c += 1) {
                entries.push({ row: r0 + r, column: c0 + c, value: grid[r][c] });
            }
        }
        if (!entries.length) return 0;
        if (entries.length > 10000) {
            window.showToast('Paste is limited to 10,000 cells at a time', 'warning');
            return 0;
        }
        api.applyCellValues(entries);
        api.setStatus?.(`Pasted ${entries.length} cells`, 'success');
        return entries.length;
    }

    function applyStructuralOperation(operationType, label) {
        if (!state.canEdit) {
            window.showToast('This workbook is view-only', 'warning');
            return false;
        }
        api.enqueueCellOp({
            operation_id: newOperationId(),
            operation_type: operationType,
            base_revision: state.revision,
            cells: [{ row: state.selectedRow, column: state.selectedColumn }],
        });
        api.setStatus?.(label, 'success');
        void api.flushPendingOps?.();
        return true;
    }

    function openCellContextMenu(event) {
        const gridHost = root.querySelector('.plexisum-grid-host');
        const rect = gridHost?.getBoundingClientRect?.() || { left: 0, top: 0 };
        const clientX = Number.isFinite(event?.clientX)
            ? event.clientX
            : rect.left + 48 + state.selectedColumn * 96;
        const clientY = Number.isFinite(event?.clientY)
            ? event.clientY
            : rect.top + 24 + state.selectedRow * 24;
        if (typeof event?.preventDefault === 'function') event.preventDefault();
        const items = [
            { label: 'Cut', shortcut: 'Ctrl+X', action: () => cutSelection() },
            { label: 'Copy', shortcut: 'Ctrl+C', action: () => copySelection() },
            { label: 'Paste', shortcut: 'Ctrl+V', action: () => void pasteSelection() },
            { label: 'Insert row above', action: () => applyStructuralOperation('insert_rows', 'Inserted a row') },
            { label: 'Insert column left', action: () => applyStructuralOperation('insert_columns', 'Inserted a column') },
            { label: 'Delete row', action: () => applyStructuralOperation('delete_rows', 'Deleted a row') },
            { label: 'Delete column', action: () => applyStructuralOperation('delete_columns', 'Deleted a column') },
            { label: 'Clear contents', shortcut: 'Delete', action: () => clearSelectionValues() },
            { label: 'Format cells…', action: () => api.openFormatRulesPanel?.() },
        ];
        openContextMenu({ clientX, clientY }, items);
        return items;
    }

    function installCellContextMenu() {
        const gridHost = root.querySelector('.plexisum-grid-host');
        if (!gridHost || gridHost.dataset?.cellContextMenuInstalled === '1') return;
        gridHost.dataset.cellContextMenuInstalled = '1';
        gridHost.addEventListener('contextmenu', openCellContextMenu);
        gridHost.addEventListener('keydown', (event) => {
            if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
                event.preventDefault();
                openCellContextMenu({});
            }
        });
    }

    installCellContextMenu();

    // ── Undo / redo history panel ──────────────────────────────────────────
    // The stacks are capped at 100 entries but had no way to inspect or jump
    // through them. The panel lists both stacks newest-first and restores a
    // chosen point by replaying the corresponding number of undo/redo steps.
    const HISTORY_LABELS = {
        set_cell: 'Edit cell',
        set_format: 'Format cells',
        insert_rows: 'Insert rows',
        insert_columns: 'Insert columns',
        delete_rows: 'Delete rows',
        delete_columns: 'Delete columns',
    };

    function historyLabel(entry) {
        const type = String(entry?.operation_type || 'edit');
        const label = HISTORY_LABELS[type] || type.replace(/_/g, ' ');
        const count = Array.isArray(entry?.forward)
            ? entry.forward.length
            : (Array.isArray(entry?.inverse) ? entry.inverse.length : 0);
        return count ? `${label} · ${count} cell${count === 1 ? '' : 's'}` : label;
    }

    async function jumpToHistoryEntry(which, index) {
        const stack = which === 'redo' ? state.redoStack : state.undoStack;
        if (!Array.isArray(stack) || index < 0 || index >= stack.length) return false;
        const steps = stack.length - 1 - index;
        const action = which === 'redo' ? api.redoLastEdit : api.undoLastEdit;
        for (let i = 0; i < steps; i += 1) await action();
        closeHistoryPanel(true);
        return true;
    }

    var historyPanelOpener = null;

    function closeHistoryPanel(restoreFocus = false) {
        const panel = live.historyPanel || document.querySelector('.plexisum-history-panel');
        const focusInside = !!(panel && panel.contains && panel.contains(document.activeElement));
        if (panel) panel.remove();
        const previous = historyPanelOpener;
        historyPanelOpener = null;
        live.historyPanel = null;
        // Removing the focused Close button or history item drops keyboard
        // focus to <body>; hand it back to the invoking control on explicit
        // dismissal. A re-open while the panel holds focus keeps the opener.
        if (restoreFocus && focusInside && previous && previous.isConnected !== false &&
            typeof previous.focus === 'function' &&
            (typeof document.contains !== 'function' || document.contains(previous))) {
            previous.focus();
        }
    }

    function openHistoryPanel() {
        // Remember the control that opened the panel so dismissal can restore
        // focus instead of dropping it on <body> when the focused node is removed.
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        const existing = document.querySelector('.plexisum-history-panel');
        const inside = !!(existing && existing.contains && active && existing.contains(active));
        const priorOpener = historyPanelOpener;
        closeHistoryPanel();
        historyPanelOpener = inside ? priorOpener
            : (active && active !== document.body && active !== document.documentElement &&
               typeof active.focus === 'function' ? active : null);
        const panel = document.createElement('div');
        panel.className = 'plexisum-history-panel plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Edit history');
        const heading = document.createElement('div');
        heading.className = 'plexisum-panel-header';
        const title = document.createElement('strong');
        title.setAttribute('role', 'heading');
        title.setAttribute('aria-level', '2');
        title.textContent = 'Edit history';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'plexisum-panel-close';
        close.setAttribute('aria-label', 'Close history');
        close.append(createHistoryIcon());
        close.appendChild(document.createTextNode(' Close'));
        close.addEventListener('click', () => closeHistoryPanel(true));
        heading.append(title, close);
        panel.appendChild(heading);

        const sections = [
            { which: 'undo', label: `Undo (${state.undoStack.length})`, entries: state.undoStack },
            { which: 'redo', label: `Redo (${state.redoStack.length})`, entries: state.redoStack },
        ];
        for (const section of sections) {
            const group = document.createElement('div');
            group.className = 'plexisum-history-section';
            const groupTitle = document.createElement('div');
            groupTitle.className = 'plexisum-history-section-title';
            groupTitle.textContent = section.label;
            group.appendChild(groupTitle);
            if (!section.entries.length) {
                const empty = document.createElement('div');
                empty.className = 'plexisum-history-empty';
                empty.textContent = 'Nothing to show';
                group.appendChild(empty);
            }
            section.entries.forEach((entry, index) => {
                const item = document.createElement('button');
                item.type = 'button';
                item.className = 'plexisum-history-item';
                item.textContent = historyLabel(entry);
                item.setAttribute('aria-label', `Restore ${section.which} point ${index + 1}: ${item.textContent}`);
                item.addEventListener('click', () => void jumpToHistoryEntry(section.which, index));
                group.appendChild(item);
            });
            panel.appendChild(group);
        }
        root.appendChild(panel);
        live.historyPanel = panel;
        return panel;
    }

    function createHistoryIcon() {
        const icon = document.createElement('i');
        icon.className = 'ph ph-clock-counter-clockwise';
        icon.setAttribute('aria-hidden', 'true');
        return icon;
    }

    Object.assign(api, { cellKey, parseCellKey, openContextMenu, selectCell, cancelEdit, commitFormulaInput, commitCell, currentCellStyle, applyFormat, applyFormatRange, syncFormatButtons, isProtectedCell, cellEntry, openWal, appendWal, removeWal, enqueueCellOp, scheduleFlush, flushPendingOps, pushUndo, updateUndoRedoButtons, applyCellsLocally, undoLastEdit, redoLastEdit, closeContextMenu, selectedBounds, cellClipboardText, copySelection, cutSelection, pasteSelection, clearSelectionValues, applyStructuralOperation, openCellContextMenu, installCellContextMenu, historyLabel, jumpToHistoryEntry, closeHistoryPanel, openHistoryPanel, formulaTokenAt, formulaNames, formulaSuggestions, renderFormulaSuggestions, applyFormulaSuggestion, acceptFormulaSuggestion, formulaSuggestionOpen, closeFormulaSuggestions, handleFormulaInput, handleFormulaKeydown, installFormulaAutocomplete });
}

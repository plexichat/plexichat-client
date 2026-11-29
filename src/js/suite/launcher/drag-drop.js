// Drag-and-drop moves with drop targets, conflict resolution and undo.
//
// A move is described by ids and a destination collection (or a reorder
// position). Pure helpers detect conflicts and build an inverse move plan;
// `createMoveHistory` keeps the last moves so a single undo is always possible.
// The DOM helpers render an accessible conflict dialog and wire collection drop
// targets. No network or storage access lives here.

import { inertDialogSiblings } from '../../ui/dialog-inert.js';

export const MOVE_LIMIT = 25;

/**
 * Detect conflicts for a proposed move. Two cases matter in a file manager:
 * dropping a folder into its own descendant (cycle) and replacing an existing
 * sibling with the same name (name collision).
 *
 * @param {Array} items flat list of {id, name, collection_id, parent_id}
 * @param {{draggedId: string, targetCollectionId: string|null, targetName?: string, relation?: string}} move
 * @returns {{kind: string, message: string}|null}
 */
export function detectConflict(items = [], move = {}) {
    const list = Array.isArray(items) ? items : [];
    const byId = new Map(list.map((item) => [String(item?.id ?? ''), item]));
    const draggedId = String(move.draggedId ?? '');
    const targetId = move.targetCollectionId == null ? null : String(move.targetCollectionId);
    if (!draggedId || draggedId === targetId) return null;

    if (move.relation === 'into') {
        // Walk ancestors of the destination; if the dragged folder appears,
        // the move would create a cycle.
        const seen = new Set();
        let cursor = targetId;
        while (cursor && byId.has(cursor) && !seen.has(cursor)) {
            seen.add(cursor);
            const node = byId.get(cursor);
            if (String(node?.id) === draggedId) {
                return { kind: 'cycle', message: 'A folder cannot be moved inside itself.' };
            }
            const parent = node?.parent_id ?? node?.parentId ?? node?.collection_id;
            cursor = parent == null || parent === '' ? null : String(parent);
        }
    }

    if (move.targetName) {
        const name = String(move.targetName).trim().toLowerCase();
        const collision = list.some((item) => (
            String(item?.collection_id ?? item?.parent_id ?? '') === String(targetId ?? '')
            && String(item?.name ?? item?.title ?? '').trim().toLowerCase() === name
            && String(item?.id) !== draggedId
        ));
        if (collision) {
            return {
                kind: 'name',
                message: `An item named "${move.targetName}" already exists here.`,
            };
        }
    }
    return null;
}

/**
 * Build a move plan and its inverse for undo. Each entry records the before
 * and after collection so the inverse restores the exact previous placement.
 */
export function buildMovePlan(moves = []) {
    const entries = (Array.isArray(moves) ? moves : [])
        .filter((move) => move && move.id != null)
        .map((move) => ({
            id: String(move.id),
            from: move.from == null ? null : String(move.from),
            to: move.to == null ? null : String(move.to),
            index: Number.isFinite(move.index) ? move.index : null,
        }));
    return {
        moves: entries,
        inverse: entries.map((entry) => ({ ...entry, from: entry.to, to: entry.from })).reverse(),
    };
}

/** Apply a plan to a flat item list, returning a new list. */
export function applyMovePlan(items = [], plan = {}) {
    const destinations = new Map(
        (Array.isArray(plan.moves) ? plan.moves : []).map((move) => [move.id, move.to]),
    );
    return (Array.isArray(items) ? items : []).map((item) => {
        const id = String(item?.id ?? '');
        return destinations.has(id) ? { ...item, collection_id: destinations.get(id) } : item;
    });
}

/** A bounded history of move plans with a single-level undo. */
export function createMoveHistory(limit = MOVE_LIMIT) {
    const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : MOVE_LIMIT;
    const stack = [];
    return {
        push(plan) {
            if (!plan || !Array.isArray(plan.moves) || !plan.moves.length) return stack.length;
            stack.push(plan);
            if (stack.length > cap) stack.shift();
            return stack.length;
        },
        undoLast() {
            if (!stack.length) return null;
            const plan = stack.pop();
            return { moves: plan.inverse.map((move) => ({ ...move })) };
        },
        peek() {
            return stack.length ? stack[stack.length - 1] : null;
        },
        get canUndo() {
            return stack.length > 0;
        },
        get size() {
            return stack.length;
        },
        clear() {
            stack.length = 0;
        },
    };
}

/** Human-readable conflict summary used in dialogs and status text. */
export function describeConflict(conflict) {
    if (!conflict) return '';
    if (conflict.kind === 'cycle') return 'That move is not possible: ' + conflict.message;
    return conflict.message || 'This item already exists here.';
}

/**
 * Render an accessible conflict dialog. Actions are only wired when callbacks
 * are supplied, so the dialog can be reused in read-only previews.
 */
export function renderConflictDialog({
    conflict,
    onCancel,
    onReplace,
    onRename,
    onMoveAnyway,
} = {}) {
    const dialog = document.createElement('div');
    dialog.className = 'plexisuite-conflict-dialog';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'plexisuite-conflict-title');
    const title = document.createElement('h2');
    title.id = 'plexisuite-conflict-title';
    title.textContent = 'Move conflict';
    const message = document.createElement('p');
    message.textContent = describeConflict(conflict);
    dialog.append(title, message);

    const actions = document.createElement('div');
    actions.className = 'plexisuite-conflict-actions';
    const add = (label, handler, cls = 'btn btn-secondary btn-sm') => {
        if (typeof handler !== 'function') return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = cls;
        button.textContent = label;
        button.addEventListener('click', handler);
        actions.appendChild(button);
    };
    add('Cancel', onCancel);
    add('Rename', onRename);
    add('Replace', onReplace, 'btn btn-danger btn-sm');
    add('Move anyway', onMoveAnyway);
    dialog.appendChild(actions);
    // The caller inserts the dialog into the page. Inert its surroundings as
    // soon as it is attached, and expose close() to restore them on dismissal.
    let restoreInert = () => {};
    globalThis.queueMicrotask(() => {
        if (dialog.parentElement) restoreInert = inertDialogSiblings(dialog);
    });
    dialog.close = () => {
        restoreInert();
        if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
    };
    return dialog;
}

/**
 * Wire collection drop targets. Each target highlights on drag-over and calls
 * `onDrop(draggedId, targetId)` with the ids from the data transfer.
 *
 * @returns {Function} cleanup
 */
export function attachCollectionDropTargets(container, { targetSelector, onDrop } = {}) {
    if (!container || typeof container.querySelectorAll !== 'function' || !targetSelector) return () => {};
    const cleanups = [];
    container.querySelectorAll(targetSelector).forEach((node) => {
        const targetId = String(node.dataset?.collectionId ?? node.dataset?.itemId ?? '');
        if (!targetId) return;
        const onDragOver = (event) => {
            event.preventDefault?.();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            node.classList.add('is-drop-target');
        };
        const onDragLeave = () => node.classList.remove('is-drop-target');
        const onDropEvent = (event) => {
            event.preventDefault?.();
            node.classList.remove('is-drop-target');
            const dragged = String(event.dataTransfer?.getData?.('text/plain') || '');
            if (dragged && dragged !== targetId) onDrop?.(dragged, targetId);
        };
        node.addEventListener('dragover', onDragOver);
        node.addEventListener('dragleave', onDragLeave);
        node.addEventListener('drop', onDropEvent);
        cleanups.push(() => {
            node.removeEventListener('dragover', onDragOver);
            node.removeEventListener('dragleave', onDragLeave);
            node.removeEventListener('drop', onDropEvent);
            node.classList.remove('is-drop-target');
        });
    });
    return () => cleanups.forEach((fn) => fn());
}

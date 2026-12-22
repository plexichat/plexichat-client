// Drag-and-drop reordering for launcher item and collection lists.
//
// The pure helpers compute the new order; the DOM helper wires HTML5 drag
// events and moves the node immediately so the user sees the reorder without
// waiting for a data refresh. Order is best-effort persisted with the
// never-throwing storage helpers.

import { readStorage, writeStorage } from '../../storage.js';

/**
 * Move `fromId` to `toId`'s position in an ordered id list.
 * @returns {string[]|null} new array, or null when either id is missing
 */
export function reorderIds(ids, fromId, toId, { after = false } = {}) {
    const list = Array.from(ids || [], String);
    const from = list.indexOf(String(fromId));
    const to = list.indexOf(String(toId));
    if (from === -1 || to === -1 || from === to) return null;
    const next = list.slice();
    const [moved] = next.splice(from, 1);
    const target = next.indexOf(String(toId));
    const index = after ? target + 1 : target;
    next.splice(index, 0, moved);
    return next;
}

/** Reorder objects by an id key, preserving their object references. */
export function reorderItems(items, fromId, toId, idKey = 'id') {
    const list = Array.isArray(items) ? items : [];
    const ids = list.map((item) => String(item?.[idKey] ?? ''));
    const next = reorderIds(ids, fromId, toId);
    if (!next) return null;
    const byId = new Map(list.map((item) => [String(item?.[idKey] ?? ''), item]));
    return next.map((id) => byId.get(id));
}

/**
 * Make direct children matching `itemSelector` draggable and reorderable.
 *
 * @param {ParentNode} container
 * @param {{itemSelector: string, onReorder?: (from: string, to: string, after: boolean) => void, after?: boolean}} options
 * @returns {Function} cleanup
 */
export function attachDragReorder(container, { itemSelector, onReorder, after = false } = {}) {
    if (!container || typeof container.querySelectorAll !== 'function' || !itemSelector) return () => {};
    const cleanupFns = [];
    let dragging = null;

    // A polite live region announces a completed reorder. Without it the move
    // is silent for screen-reader users even though the DOM node has moved.
    const live = typeof document !== 'undefined' ? document.createElement('div') : null;
    if (live) {
        live.className = 'suite-sr-only plexisuite-reorder-announcer';
        live.setAttribute('role', 'status');
        live.setAttribute('aria-live', 'polite');
        live.setAttribute('aria-atomic', 'true');
        container.appendChild(live);
    }
    let lastAnnouncement = '';
    const announce = (message) => {
        if (!live || message === lastAnnouncement) return;
        lastAnnouncement = message;
        live.textContent = message;
    };

    const NATIVE_FOCUSABLE = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
    // The Alt+Arrow handler below is useless unless the reorderable node can
    // receive keyboard focus. Launcher cards are plain <article>/<div> nodes,
    // so add a tab stop when the caller has not supplied one (e.g. a roving
    // tabindex owned by the file manager).
    const ensureFocusable = (node) => {
        if (node.hasAttribute?.('tabindex')) return;
        const tag = String(node.tagName || '').toUpperCase();
        if (NATIVE_FOCUSABLE.has(tag) || (tag === 'A' && node.hasAttribute('href'))) return;
        node.tabIndex = 0;
    };

    const idOf = (node) => String(node?.dataset?.itemId || node?.dataset?.collectionId || '');

    // Alt+Arrow is the keyboard equivalent of the drag move. A title tooltip is
    // not reliably announced when a card receives focus, so document the keys
    // on the item itself -- the same contract the file-tab and sheet-tab
    // reorder surfaces expose.
    const KEYBOARD_MOVE_SHORTCUTS = 'Alt+ArrowUp Alt+ArrowLeft Alt+ArrowDown Alt+ArrowRight';

    // The single move routine shared by mouse drag and keyboard reorder. Both
    // paths move the same DOM node and report the same (from, to, after) triple.
    const applyMove = (draggedNode, fromId, targetNode, placeAfter) => {
        if (!draggedNode || !targetNode || draggedNode === targetNode) return;
        const toId = idOf(targetNode);
        if (!fromId || fromId === toId) return;
        if (placeAfter) targetNode.after(draggedNode);
        else targetNode.before(draggedNode);
        onReorder?.(fromId, toId, placeAfter);
        announce(`Moved ${fromId} ${placeAfter ? 'after' : 'before'} ${toId}`);
    };

    // Nearest reorderable element sibling, skipping non-item children (sort
    // bars, sentinels) that may share the container.
    const nearestItemSibling = (start, direction) => {
        let cursor = start;
        while (cursor) {
            cursor = direction < 0 ? cursor.previousElementSibling : cursor.nextElementSibling;
            if (cursor && idOf(cursor)) return cursor;
        }
        return null;
    };

    container.querySelectorAll(itemSelector).forEach((node) => {
        const id = idOf(node);
        if (!id) return;
        node.setAttribute('draggable', 'true');
        node.classList.add('plexisuite-draggable');
        ensureFocusable(node);
        node.setAttribute('aria-keyshortcuts', KEYBOARD_MOVE_SHORTCUTS);

        const onDragStart = (event) => {
            dragging = node;
            if (event.dataTransfer && typeof event.dataTransfer.setData === 'function') {
                event.dataTransfer.setData('text/plain', id);
                event.dataTransfer.effectAllowed = 'move';
            }
            node.classList.add('is-dragging');
        };
        const onDragOver = (event) => {
            event.preventDefault?.();
            node.classList.add('is-drop-target');
        };
        const onDragLeave = () => node.classList.remove('is-drop-target');
        const onDrop = (event) => {
            event.preventDefault?.();
            node.classList.remove('is-drop-target');
            const from = String(
                (event.dataTransfer && event.dataTransfer.getData?.('text/plain'))
                || dragging?.dataset?.itemId || dragging?.dataset?.collectionId || '',
            );
            if (!from || from === id || !dragging) return;
            applyMove(dragging, from, node, after || Boolean(event.shiftKey));
        };
        const onDragEnd = () => {
            node.classList.remove('is-dragging', 'is-drop-target');
            dragging = null;
        };
        const onKeyDown = (event) => {
            if (!event.altKey) return;
            let sibling;
            let placeAfter;
            if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                sibling = nearestItemSibling(node, -1);
                placeAfter = false;
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                sibling = nearestItemSibling(node, 1);
                placeAfter = true;
            } else return;
            if (!sibling) return;
            event.preventDefault?.();
            applyMove(node, id, sibling, placeAfter);
            // before()/after() detach and re-insert the focused node, which
            // drops keyboard focus to <body>. The file-tab and sheet-tab
            // reorders restore focus to the moved item; do the same here so a
            // second Alt+Arrow press keeps moving the same item.
            if (typeof node.focus === 'function') node.focus();
        };

        node.addEventListener('dragstart', onDragStart);
        node.addEventListener('dragover', onDragOver);
        node.addEventListener('dragleave', onDragLeave);
        node.addEventListener('drop', onDrop);
        node.addEventListener('dragend', onDragEnd);
        node.addEventListener('keydown', onKeyDown);
        cleanupFns.push(() => {
            node.removeEventListener('dragstart', onDragStart);
            node.removeEventListener('dragover', onDragOver);
            node.removeEventListener('dragleave', onDragLeave);
            node.removeEventListener('drop', onDrop);
            node.removeEventListener('dragend', onDragEnd);
            node.removeEventListener('keydown', onKeyDown);
            node.removeAttribute('draggable');
            node.removeAttribute('aria-keyshortcuts');
        });
    });

    return () => {
        cleanupFns.forEach((fn) => fn());
        live?.remove?.();
    };
}

// A stored order is attacker-influencable (local storage is writable by any
// script on the origin, and a stale/corrupt value can outlive a schema change).
// Cap it so a tampered payload cannot make JSON.parse allocate a huge array or
// make applyStoredOrder churn the DOM with thousands of bogus ids.
export const MAX_STORED_ORDER_IDS = 500;
export const MAX_STORED_ID_LENGTH = 256;
const MAX_STORED_ORDER_JSON_LENGTH = MAX_STORED_ORDER_IDS * (MAX_STORED_ID_LENGTH + 4) + 2;

/**
 * Coerce an arbitrary id sequence into a bounded, de-duplicated list of
 * non-empty strings. Junk entries (objects, nulls, empty or oversized ids) are
 * dropped rather than String()-coerced into garbage like "[object Object]".
 * @param {unknown} ids
 * @returns {string[]}
 */
export function normalizeStoredOrder(ids) {
    if (!Array.isArray(ids)) return [];
    const result = [];
    const seen = new Set();
    for (const value of ids) {
        if (result.length >= MAX_STORED_ORDER_IDS) break;
        if (typeof value !== 'string' && typeof value !== 'number') continue;
        const id = String(value);
        if (!id || !id.trim() || id.length > MAX_STORED_ID_LENGTH || seen.has(id)) continue;
        seen.add(id);
        result.push(id);
    }
    return result;
}

/** Read a persisted id order (guarded — corrupt or oversized data yields []). */
export function readStoredOrder(key) {
    const raw = readStorage(key, '[]');
    // Reject oversized payloads before parsing so a tampered value cannot make
    // JSON.parse allocate an unbounded array in the first place.
    if (typeof raw !== 'string' || raw.length > MAX_STORED_ORDER_JSON_LENGTH) return [];
    try {
        return normalizeStoredOrder(JSON.parse(raw || '[]'));
    } catch {
        return [];
    }
}

/** Persist an id order (best-effort, bounded and de-duplicated). */
export function writeStoredOrder(key, ids) {
    writeStorage(key, JSON.stringify(normalizeStoredOrder(ids)));
}

/** Reorder DOM nodes to match a stored id order. */
export function applyStoredOrder(container, selector, key, datasetKey = 'itemId') {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    const order = readStoredOrder(key);
    if (!order.length) return;
    const nodes = Array.from(container.querySelectorAll(selector));
    const byId = new Map(nodes.map((node) => [String(node.dataset?.[datasetKey] || ''), node]));
    const ordered = [];
    for (const id of order) {
        const node = byId.get(id);
        if (node) ordered.push(node);
    }
    // Items not present in the saved order (e.g. newly created ones) follow
    // the remembered ones rather than jumping ahead of them.
    for (const node of nodes) {
        if (!ordered.includes(node)) ordered.push(node);
    }
    for (const node of ordered) container.appendChild(node);
}

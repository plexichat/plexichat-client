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

    container.querySelectorAll(itemSelector).forEach((node) => {
        const id = String(node.dataset?.itemId || node.dataset?.collectionId || '');
        if (!id) return;
        node.setAttribute('draggable', 'true');
        node.classList.add('plexisuite-draggable');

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
            const placeAfter = after || Boolean(event.shiftKey);
            if (placeAfter) node.after(dragging);
            else node.before(dragging);
            onReorder?.(from, id, placeAfter);
        };
        const onDragEnd = () => {
            node.classList.remove('is-dragging', 'is-drop-target');
            dragging = null;
        };

        node.addEventListener('dragstart', onDragStart);
        node.addEventListener('dragover', onDragOver);
        node.addEventListener('dragleave', onDragLeave);
        node.addEventListener('drop', onDrop);
        node.addEventListener('dragend', onDragEnd);
        cleanupFns.push(() => {
            node.removeEventListener('dragstart', onDragStart);
            node.removeEventListener('dragover', onDragOver);
            node.removeEventListener('dragleave', onDragLeave);
            node.removeEventListener('drop', onDrop);
            node.removeEventListener('dragend', onDragEnd);
            node.removeAttribute('draggable');
        });
    });

    return () => cleanupFns.forEach((fn) => fn());
}

/** Read a persisted id order (guarded — corrupt JSON yields []). */
export function readStoredOrder(key) {
    try {
        const parsed = JSON.parse(readStorage(key, '[]') || '[]');
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

/** Persist an id order (best-effort). */
export function writeStoredOrder(key, ids) {
    writeStorage(key, JSON.stringify(Array.isArray(ids) ? ids.map(String) : []));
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

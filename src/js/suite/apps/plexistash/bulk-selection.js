/**
 * PlexiStash bulk selection: shift-click ranges and select-all.
 *
 * Pure state helpers plus a small controller so the behaviour is testable
 * without a DOM. Selection never performs an action itself — it only chooses
 * which ids are handed to the permission-checked bulk callbacks.
 */

import { isEditableTarget } from '../../../app/shortcut-guard.js';

function itemId(item) {
    if (item && typeof item === 'object') return String(item.id ?? '');
    return String(item ?? '');
}

function idsOf(items) {
    return (Array.isArray(items) ? items : []).map(itemId).filter(Boolean);
}

/**
 * Ids between ``anchorId`` and ``targetId`` in visible-item order (inclusive).
 * Either endpoint missing yields an empty range.
 * @param {Array<{id: string|number}>|Array<string|number>} items
 * @param {string|number} anchorId
 * @param {string|number} targetId
 * @returns {string[]}
 */
export function getSelectionRange(items, anchorId, targetId) {
    const ids = idsOf(items);
    const from = ids.indexOf(String(anchorId));
    const to = ids.indexOf(String(targetId));
    if (from === -1 || to === -1) return [];
    const start = Math.min(from, to);
    const end = Math.max(from, to);
    return ids.slice(start, end + 1);
}

/**
 * Extend an existing selection with the range between anchor and target.
 * @returns {Set<string>} a new set (inputs are never mutated)
 */
export function applyShiftSelection({ items, anchorId, targetId, selected = new Set() }) {
    const next = new Set(selected);
    for (const id of getSelectionRange(items, anchorId, targetId)) next.add(id);
    return next;
}

/**
 * Select every visible item, or clear them all when everything is selected.
 * @returns {Set<string>} a new set
 */
export function toggleSelectAll({ items, selected = new Set() }) {
    const ids = idsOf(items);
    const next = new Set(selected);
    const allSelected = ids.length > 0 && ids.every((id) => next.has(id));
    for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
    }
    return next;
}

/** True for Ctrl/Cmd+A (but not AltGr-style combinations). */
export function isSelectAllShortcut(event = {}) {
    if (isEditableTarget(event.target)) return false;
    return Boolean((event.ctrlKey || event.metaKey) && !event.altKey
        && String(event.key || '').toLowerCase() === 'a');
}

/**
 * Create a selection controller over an ordered list of items.
 * @param {{items?: Array, onChange?: (selected: Set<string>) => void}} [options]
 */
export function createBulkSelection({ items = [], onChange } = {}) {
    let current = Array.isArray(items) ? items : [];
    let selected = new Set();
    let anchorId = null;

    function notify() {
        onChange?.(new Set(selected));
    }

    return {
        get items() { return current; },
        get selected() { return new Set(selected); },
        get anchorId() { return anchorId; },
        get size() { return selected.size; },
        setItems(next) {
            current = Array.isArray(next) ? next : [];
            const valid = new Set(idsOf(current));
            selected = new Set([...selected].filter((id) => valid.has(id)));
            if (anchorId != null && !valid.has(anchorId)) anchorId = null;
            notify();
        },
        isSelected(id) { return selected.has(String(id)); },
        select(id) {
            selected.add(String(id));
            anchorId = String(id);
            notify();
        },
        deselect(id) {
            selected.delete(String(id));
            notify();
        },
        /**
         * Plain clicks toggle one item and move the anchor; shift-clicks extend
         * the selection from the anchor across the visible range.
         */
        toggle(id, { shiftKey = false } = {}) {
            const key = String(id);
            if (shiftKey && anchorId != null) {
                selected = applyShiftSelection({
                    items: current, anchorId, targetId: key, selected,
                });
            } else {
                if (selected.has(key)) selected.delete(key);
                else selected.add(key);
                anchorId = key;
            }
            notify();
        },
        selectAll() {
            const ids = idsOf(current);
            ids.forEach((id) => selected.add(id));
            notify();
        },
        toggleAll() {
            selected = toggleSelectAll({ items: current, selected });
            notify();
        },
        clear() {
            selected.clear();
            anchorId = null;
            notify();
        },
    };
}

/**
 * Render a tri-state "select all" checkbox bound to a controller.
 * @param {{controller: object, label?: string}} options
 * @returns {HTMLInputElement}
 */
export function renderSelectAllCheckbox({ controller, label = 'Select all files' } = {}) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'plexistash-select-all';
    checkbox.setAttribute('aria-label', label);

    function sync() {
        const ids = idsOf(controller.items);
        const count = ids.filter((id) => controller.isSelected(id)).length;
        checkbox.checked = ids.length > 0 && count === ids.length;
        checkbox.indeterminate = count > 0 && count < ids.length;
        checkbox.disabled = ids.length === 0;
    }

    checkbox.addEventListener('change', () => {
        if (checkbox.checked) controller.selectAll();
        else controller.clear();
        sync();
    });
    sync();
    return checkbox;
}

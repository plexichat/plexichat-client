// List selection semantics for the launcher: plain click selects one item,
// Ctrl/Cmd-click toggles membership, and Shift-click selects the inclusive
// range between the previous anchor and the clicked item. The pure reducer is
// DOM-free so the tricky modifier combinations can be unit-tested directly.

/**
 * @typedef {Object} SelectionClickResult
 * @property {Set<string>} selection - the next set of selected ids
 * @property {string|null} anchor - the anchor id to remember for the next range
 * @property {boolean} selected - whether the clicked item ends up selected
 * @property {string[]} [range] - ids added by a shift-range, when applicable
 */

/**
 * Compute the next selection after a click.
 *
 * @param {Object} opts
 * @param {string|number} opts.itemId - id of the clicked item
 * @param {Array<string|number>} [opts.orderedIds] - ids in visible order
 * @param {Iterable<string|number>} [opts.selection] - currently selected ids
 * @param {string|number|null} [opts.anchorId] - previous range anchor
 * @param {boolean} [opts.shiftKey] - shift modifier
 * @param {boolean} [opts.toggleKey] - ctrl (Windows/Linux) or meta (macOS)
 * @returns {SelectionClickResult}
 */
export function applySelectionClick({
    itemId,
    orderedIds = [],
    selection = new Set(),
    anchorId = null,
    shiftKey = false,
    toggleKey = false,
} = {}) {
    const id = String(itemId);
    const next = new Set(Array.from(selection, String));
    const ids = Array.from(orderedIds, String);
    const anchor = anchorId == null ? null : String(anchorId);

    // Shift-click: select the contiguous visible range from the anchor to the
    // clicked item. The anchor is preserved so repeated shifts grow/shrink the
    // range. Without a usable anchor it degrades to a plain selection.
    if (shiftKey && anchor != null && ids.includes(anchor)) {
        const from = ids.indexOf(anchor);
        const to = ids.indexOf(id);
        if (to !== -1) {
            const low = Math.min(from, to);
            const high = Math.max(from, to);
            const range = ids.slice(low, high + 1);
            range.forEach((value) => next.add(value));
            return { selection: next, anchor, selected: next.has(id), range };
        }
    }

    // Ctrl/Cmd-click toggles one item without disturbing the others and moves
    // the anchor to that item so a following shift-click starts from there.
    if (toggleKey) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { selection: next, anchor: id, selected: next.has(id) };
    }

    // Plain click is radio-like: only the clicked item stays selected, and a
    // second click on that sole item clears the selection entirely.
    const onlyThis = next.size === 1 && next.has(id);
    next.clear();
    if (!onlyThis) next.add(id);
    return { selection: next, anchor: id, selected: next.has(id) };
}

/** True when the event carries the platform multi-select modifier. */
export function isToggleModifier(event) {
    return Boolean(event && (event.ctrlKey || event.metaKey));
}

/**
 * Collect item ids from a list container in DOM order. Falls back to the
 * document so callers without a direct handle still get a usable range.
 *
 * @param {ParentNode} [root]
 * @returns {string[]}
 */
export function getOrderedItemIds(root = null) {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    if (!scope || typeof scope.querySelectorAll !== 'function') return [];
    const nodes = scope.querySelectorAll('[data-stash-select], [data-item-id]');
    const seen = new Set();
    const ids = [];
    nodes.forEach((node) => {
        const id = String(node.dataset?.itemId || '');
        if (id && !seen.has(id)) {
            seen.add(id);
            ids.push(id);
        }
    });
    return ids;
}

// Per-container anchors keep the range origin independent for each list on the
// page (e.g. recent work vs. a domain item grid).
const anchors = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

export function getSelectionAnchor(container) {
    return container && anchors ? (anchors.get(container) ?? null) : null;
}

export function setSelectionAnchor(container, id) {
    if (container && anchors) anchors.set(container, id == null ? null : String(id));
}

export function clearSelectionAnchor(container) {
    if (container && anchors) anchors.delete(container);
}

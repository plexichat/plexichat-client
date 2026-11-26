// Full keyboard operation for launcher file-manager lists.
//
// Arrows move a single visible focus, Enter opens, Space toggles selection,
// Delete requests deletion, F2 requests rename, and Escape clears the focus /
// selection. The reducer is DOM-free (so grid arithmetic is unit-testable);
// the DOM helper applies a roving tabindex and a visible focus class.

const MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/**
 * Compute the next focused index in a list or grid.
 *
 * @param {string} key
 * @param {{index?: number, count?: number, columns?: number}} state
 * @returns {{index: number, changed: boolean, preventDefault: boolean}}
 */
export function moveFocus(key, { index = -1, count = 0, columns = 1 } = {}) {
    const base = { index, changed: false, preventDefault: false };
    if (count <= 0) return base;
    const cols = Number.isFinite(columns) && columns > 1 ? Math.floor(columns) : 1;
    const current = index < 0 ? -1 : Math.min(index, count - 1);
    let next = current;

    switch (key) {
        case 'ArrowRight': next = current < 0 ? 0 : current + 1; break;
        case 'ArrowLeft': next = current < 0 ? 0 : current - 1; break;
        case 'ArrowDown': next = current < 0 ? 0 : current + cols; break;
        case 'ArrowUp': next = current < 0 ? 0 : current - cols; break;
        case 'Home': next = 0; break;
        case 'End': next = count - 1; break;
        default: return base;
    }

    // Clamp horizontally within the touched row and vertically to the list.
    if (cols > 1 && key === 'ArrowRight' && current >= 0 && Math.floor(current / cols) !== Math.floor(Math.max(next, 0) / cols)) {
        next = current;
    }
    if (cols > 1 && key === 'ArrowLeft' && current > 0 && Math.floor(current / cols) !== Math.floor(Math.max(next, 0) / cols)) {
        next = current;
    }
    if (next < 0 || next >= count) next = current;
    return { index: next, changed: next !== current, preventDefault: MOVE_KEYS.has(key) };
}

/**
 * Resolve a keypress into an intent. Commands ignore the current index except
 * to pass it through, so callers always act on the visible focus.
 *
 * @param {string} key
 * @param {{index?: number, count?: number, columns?: number}} [state]
 * @returns {{type: string, index: number, preventDefault: boolean}}
 */
export function resolveFileKey(key, state = {}) {
    const index = Number.isFinite(state.index) ? state.index : -1;
    const count = Number.isFinite(state.count) ? state.count : 0;
    if (MOVE_KEYS.has(key)) {
        const moved = moveFocus(key, { ...state, index, count });
        return { type: 'move', index: moved.index, preventDefault: true };
    }
    switch (key) {
        case 'Enter': return { type: 'open', index, preventDefault: true };
        case ' ': return { type: 'toggle', index, preventDefault: true };
        case 'Delete':
        case 'Backspace': return { type: 'delete', index, preventDefault: true };
        case 'F2': return { type: 'rename', index, preventDefault: true };
        case 'Escape': return { type: 'clear', index, preventDefault: true };
        default: return { type: 'none', index, preventDefault: false };
    }
}

/** Apply roving tabindex + a visible focus class to the item at `index`. */
export function applyRovingFocus(container, index, itemSelector = '[data-item-id]') {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    const nodes = Array.from(container.querySelectorAll(itemSelector));
    if (!nodes.length) return;
    const active = index >= 0 && index < nodes.length ? index : -1;
    nodes.forEach((node, i) => {
        const isActive = i === active;
        node.tabIndex = isActive ? 0 : -1;
        node.classList.toggle('is-keyboard-focused', isActive);
        if (isActive && typeof node.focus === 'function') node.focus();
    });
}

/**
 * Wire keyboard navigation onto a list/grid container.
 *
 * @returns {Function} cleanup
 */
export function attachKeyboardNav(container, {
    itemSelector = '[data-item-id]',
    columns = 1,
    onOpen,
    onToggle,
    onDelete,
    onRename,
    onEscape,
} = {}) {
    if (!container || typeof container.addEventListener !== 'function') return () => {};
    let index = -1;
    const nodes = () => Array.from(container.querySelectorAll(itemSelector));

    const onKeydown = (event) => {
        const list = nodes();
        if (!list.length) return;
        // Ignore keys aimed at nested inputs so typing in rename fields works.
        const tag = event.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const result = resolveFileKey(event.key, { index, count: list.length, columns });
        if (result.preventDefault) event.preventDefault?.();
        if (result.type === 'move') {
            index = result.index;
            applyRovingFocus(container, index, itemSelector);
            return;
        }
        const item = list[index];
        if (result.type === 'open' && item) onOpen?.(item, index);
        else if (result.type === 'toggle' && item) onToggle?.(item, index);
        else if (result.type === 'delete' && item) onDelete?.(item, index);
        else if (result.type === 'rename' && item) onRename?.(item, index);
        else if (result.type === 'clear') {
            index = -1;
            applyRovingFocus(container, -1, itemSelector);
            onEscape?.();
        }
    };

    container.addEventListener('keydown', onKeydown);
    return () => container.removeEventListener('keydown', onKeydown);
}

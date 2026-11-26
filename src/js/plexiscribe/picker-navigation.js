/**
 * Shared roving-focus keyboard navigation for PlexiScribe pickers.
 *
 * Symbol palettes, equation catalogues and thesaurus lists are button grids.
 * Without this helper they are only reachable by an exhausting Tab tour (or a
 * mouse). Arrow keys move focus within the grid, Home/End jump to the ends,
 * and only one item is in the tab order at a time.
 */

/**
 * @param {Element} container
 * @param {object} [options]
 * @param {string} [options.selector='button'] Items to make navigable.
 * @param {number} [options.columns=0] Grid width for up/down movement; 0 = linear.
 * @param {Function} [options.onFocus] Optional callback receiving the focused item.
 */
export function enablePickerNavigation(container, options = {}) {
    if (!container) return () => {};
    const selector = options.selector || 'button';
    const columns = Math.max(0, Number(options.columns) || 0);
    const items = Array.from(container.querySelectorAll(selector)).filter((el) => !el.disabled);
    if (!items.length) return () => {};

    let index = 0;
    items.forEach((item, i) => {
        item.tabIndex = i === 0 ? 0 : -1;
        if (!item.getAttribute('aria-label')) {
            const text = (item.textContent || '').trim();
            if (text) item.setAttribute('aria-label', text);
        }
    });

    function focusAt(next) {
        if (!items.length) return;
        index = (next + items.length) % items.length;
        items.forEach((item, i) => { item.tabIndex = i === index ? 0 : -1; });
        items[index].focus();
        if (typeof options.onFocus === 'function') options.onFocus(items[index], index);
    }

    function onKeyDown(event) {
        let next;
        switch (event.key) {
            case 'ArrowRight': next = index + 1; break;
            case 'ArrowLeft': next = index - 1; break;
            case 'ArrowDown': next = index + (columns || 1); break;
            case 'ArrowUp': next = index - (columns || 1); break;
            case 'Home': next = 0; break;
            case 'End': next = items.length - 1; break;
            default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        focusAt(next);
    }

    items.forEach((item) => item.addEventListener('keydown', onKeyDown));
    // Keep the roving index in sync when a user tabs/clicks into an item.
    items.forEach((item, i) => item.addEventListener('focus', () => {
        if (i === index) return;
        index = i;
        items.forEach((other, j) => { other.tabIndex = j === index ? 0 : -1; });
    }));

    focusAt(0);
    return () => items.forEach((item) => item.removeEventListener('keydown', onKeyDown));
}

/** Move focus from one picker grid to the next (used by the equation input). */
export function focusFirstItem(container, selector = 'button') {
    const item = container && container.querySelector(selector);
    if (item && typeof item.focus === 'function') item.focus();
    return item || null;
}

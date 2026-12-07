/**
 * Roving tabindex helper for suite chrome (app rail and command ribbon).
 *
 * A group keeps a single tab stop; arrow keys move focus within it. Disabled
 * and hidden items are skipped so keyboard users never land on dead controls.
 */

export function isNavigable(item) {
    if (!item || item.disabled) return false;
    if (item.hidden) return false;
    if (item.getAttribute?.('aria-hidden') === 'true') return false;
    if (item.getAttribute?.('aria-disabled') === 'true') return false;
    if (item.classList?.contains('hidden')) return false;
    // A control inside a collapsed subtree (e.g. the suite settings menu
    // while it is closed) is invisible to keyboard users as well. Skip it so
    // arrow keys can never park focus on a hidden link.
    for (let parent = item.parentElement; parent; parent = parent.parentElement) {
        if (parent.hidden
            || parent.getAttribute?.('aria-hidden') === 'true'
            || parent.classList?.contains('hidden')) return false;
    }
    return true;
}

/**
 * Write the tab stops for a group.
 *
 * @param {Array<HTMLElement>} items
 * @param {number} activeIndex
 * @returns {number} the index that actually received tabindex="0"
 */
export function setRovingTabindex(items, activeIndex = 0) {
    const list = Array.isArray(items) ? items : [];
    let target = activeIndex;
    if (!isNavigable(list[target])) {
        target = list.findIndex(isNavigable);
    }
    list.forEach((item, index) => {
        item.setAttribute('tabindex', index === target && isNavigable(item) ? '0' : '-1');
    });
    return target;
}

/**
 * Create a focus controller for a container's items.
 *
 * @param {Array<HTMLElement>} items
 * @param {{orientation?: 'vertical'|'horizontal', wrap?: boolean,
 *   onActivate?: Function}} options
 */
export function createRovingFocus(items, {
    orientation = 'vertical',
    wrap = true,
    onActivate = null,
} = {}) {
    let list = Array.isArray(items) ? items : [];
    let activeIndex = Math.max(0, list.findIndex(isNavigable));

    // An item may already carry the tab stop (e.g. from the active rail app).
    const declared = list.findIndex((item) => item?.getAttribute?.('tabindex') === '0' && isNavigable(item));
    if (declared >= 0) activeIndex = declared;
    setRovingTabindex(list, activeIndex);

    const navigableIndices = () => list.map((item, index) => (isNavigable(item) ? index : -1))
        .filter((index) => index >= 0);

    const focusAt = (index) => {
        const navigable = navigableIndices();
        if (!navigable.length) return;
        const position = navigable.indexOf(index);
        const safe = position >= 0 ? index : navigable[0];
        activeIndex = safe;
        setRovingTabindex(list, activeIndex);
        list[activeIndex]?.focus?.();
    };

    /** Retarget the Tab stop without moving focus (route / state changes). */
    const setActive = (index) => {
        activeIndex = setRovingTabindex(list, index);
        return activeIndex;
    };

    /** Revalidate the Tab stop after items become disabled or hidden. */
    const refresh = () => {
        activeIndex = setRovingTabindex(list, activeIndex);
        return activeIndex;
    };

    const step = (direction) => {
        const navigable = navigableIndices();
        if (!navigable.length) return;
        const position = navigable.indexOf(activeIndex);
        let next = position + direction;
        if (wrap) {
            next = (next + navigable.length) % navigable.length;
        } else {
            next = Math.min(navigable.length - 1, Math.max(0, next));
        }
        focusAt(navigable[next]);
    };

    const jump = (which) => {
        const navigable = navigableIndices();
        if (!navigable.length) return;
        focusAt(which === 'first' ? navigable[0] : navigable[navigable.length - 1]);
    };

    const primary = orientation === 'horizontal'
        ? ['ArrowRight', 'ArrowLeft']
        : ['ArrowDown', 'ArrowUp'];

    const handleKeydown = (event) => {
        if (!event) return false;
        if (event.key === primary[0]) {
            event.preventDefault();
            step(1);
            return true;
        }
        if (event.key === primary[1]) {
            event.preventDefault();
            step(-1);
            return true;
        }
        if (event.key === 'Home') {
            event.preventDefault();
            jump('first');
            return true;
        }
        if (event.key === 'End') {
            event.preventDefault();
            jump('last');
            return true;
        }
        if ((event.key === 'Enter' || event.key === ' ') && typeof onActivate === 'function') {
            event.preventDefault();
            onActivate(list[activeIndex], activeIndex);
            return true;
        }
        return false;
    };

    return {
        handleKeydown,
        focusAt,
        setActive,
        refresh,
        getItems: () => list.slice(),
        first: () => jump('first'),
        last: () => jump('last'),
        next: () => step(1),
        previous: () => step(-1),
        getActiveIndex: () => activeIndex,
        setItems(next) {
            list = Array.isArray(next) ? next : [];
            activeIndex = Math.max(0, list.findIndex(isNavigable));
            setRovingTabindex(list, activeIndex);
        },
    };
}

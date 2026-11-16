/**
 * Collapsible app-rail state for narrow suite viewports.
 *
 * The rail auto-collapses below the phone breakpoint but users can override
 * it; the choice is persisted per session. Keeping the state machine here (as
 * opposed to inside shell.js) makes the breakpoint strategy testable without
 * a browser layout engine.
 */

export const RAIL_COLLAPSE_QUERY = '(width <= 600px)';
const PREFERENCE_KEY = 'plexisuite.rail.collapsed';

export function readCollapsePreference(storage, key = PREFERENCE_KEY) {
    if (!storage) return null;
    try {
        const value = storage.getItem(key);
        if (value === 'true') return true;
        if (value === 'false') return false;
    } catch {
        // Storage can be blocked; fall back to the breakpoint default.
    }
    return null;
}

export function saveCollapsePreference(storage, collapsed, key = PREFERENCE_KEY) {
    if (!storage) return false;
    try {
        storage.setItem(key, collapsed ? 'true' : 'false');
        return true;
    } catch {
        return false;
    }
}

/**
 * Apply rail collapse state to a frame and keep the disclosure trigger in sync.
 *
 * @returns {boolean} the applied state
 */
export function applyRailCollapse(frame, collapsed, toggle = null) {
    if (!frame?.classList) return false;
    const state = Boolean(collapsed);
    frame.classList.toggle('suite-rail-collapsed', state);
    if (toggle?.setAttribute) {
        toggle.setAttribute('aria-expanded', state ? 'false' : 'true');
        toggle.setAttribute('aria-label', state ? 'Show app rail' : 'Hide app rail');
        toggle.setAttribute('aria-controls', frame.querySelector?.('.suite-rail')?.id || 'suite-rail-nav');
    }
    return state;
}

/**
 * @param {{frame: HTMLElement, toggle: HTMLElement, media?: MediaQueryList,
 *   storage?: Storage, doc?: Document}} options
 */
export function createRailToggle({
    frame,
    toggle,
    media = null,
    storage = null,
} = {}) {
    if (!frame || !toggle) {
        return { toggle: () => false, sync: () => false, isCollapsed: () => false, destroy() {} };
    }
    let collapsed = readCollapsePreference(storage) ?? Boolean(media?.matches);
    applyRailCollapse(frame, collapsed, toggle);

    const apply = (next) => {
        collapsed = applyRailCollapse(frame, next, toggle);
        saveCollapsePreference(storage, collapsed);
        return collapsed;
    };
    const onClick = () => apply(!collapsed);
    const onMediaChange = (event) => {
        // Only auto-follow the viewport when the user has not chosen a state.
        if (readCollapsePreference(storage) === null) apply(Boolean(event.matches));
    };
    toggle.addEventListener('click', onClick);
    media?.addEventListener?.('change', onMediaChange);

    return {
        toggle: () => apply(!collapsed),
        sync: () => apply(collapsed),
        isCollapsed: () => collapsed,
        destroy() {
            toggle.removeEventListener('click', onClick);
            media?.removeEventListener?.('change', onMediaChange);
        },
    };
}

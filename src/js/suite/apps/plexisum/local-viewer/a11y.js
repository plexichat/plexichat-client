/**
 * Accessibility helpers for the local PlexiSum viewer.
 *
 * A single polite live region carries selection/edit announcements and an
 * assertive one carries errors, so screen-reader users hear what changed
 * without a toast stealing focus. Helpers here are DOM-only and injected into
 * the viewer, keeping them deterministic under happy-dom in CI.
 */

/** Create the viewer's paired live regions. */
export function createAnnouncer(doc = globalThis.document) {
    const wrapper = doc.createElement('div');
    wrapper.className = 'plexisum-a11y-announcer';

    const polite = doc.createElement('div');
    polite.className = 'plexisum-sr-only';
    polite.setAttribute('role', 'status');
    polite.setAttribute('aria-live', 'polite');
    polite.setAttribute('aria-atomic', 'true');

    const assertive = doc.createElement('div');
    assertive.className = 'plexisum-sr-only';
    assertive.setAttribute('role', 'alert');
    assertive.setAttribute('aria-live', 'assertive');
    assertive.setAttribute('aria-atomic', 'true');

    wrapper.append(polite, assertive);

    function announce(message, tone = 'info') {
        const text = String(message ?? '');
        if (!text) return;
        // Only errors interrupt the user. A warning is advisory and belongs in
        // the polite region, matching the toast policy everywhere else (an
        // assertive warning pre-empts whatever is currently being spoken).
        const target = tone === 'error' ? assertive : polite;
        // Writing the same string twice is not announced by most screen
        // readers; alternate a trailing zero-width space to force a change.
        target.textContent = text === target.textContent ? `${text}\u200b` : text;
    }

    function clear() {
        polite.textContent = '';
        assertive.textContent = '';
    }

    wrapper.announce = announce;
    wrapper.clear = clear;
    return wrapper;
}

/**
 * True only when `node` is a live, announced programmatic focus target.
 * The captured opener can be detached by a re-render or hidden with
 * `aria-hidden`, `[hidden]`, `inert` or `display:none` while the panel is open.
 */
function isFocusReturnTarget(node, doc) {
    if (!node || typeof node.focus !== 'function') return false;
    if (node.isConnected === false) return false;
    if (!doc) return true;
    if (node === doc.body || node === doc.documentElement) return false;
    if (typeof doc.contains === 'function' && !doc.contains(node)) return false;
    if (node.disabled === true) return false;
    if (node.hasAttribute?.('inert') || node.closest?.('[inert]')) return false;
    if (node.getAttribute?.('aria-hidden') === 'true' || node.closest?.('[aria-hidden="true"]')) return false;
    if (node.hasAttribute?.('hidden') || node.closest?.('[hidden]')) return false;
    if (node.style?.display === 'none') return false;
    return true;
}

/** First still-connected, visible focusable control in the document body. */
function defaultFocusFallback(doc, selector) {
    if (!doc || typeof doc.body?.querySelectorAll !== 'function') return null;
    const nodes = Array.from(doc.body.querySelectorAll(selector));
    return nodes.find((node) => isFocusReturnTarget(node, doc)) || null;
}

/** Keep Tab inside a modal panel and restore focus to the opener on detach. */
export function trapFocus(panel, doc = globalThis.document) {
    const previous = doc.activeElement;
    const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function onKeydown(event) {
        if (event.key !== 'Tab') return;
        // Re-read the live DOM on every Tab: async loads and re-renders replace
        // the dialog's controls, and a cached list would wrap focus to detached
        // nodes that are no longer in the document.
        const items = Array.from(panel.querySelectorAll(selector)).filter((el) => !el.hidden);
        if (!items.length) {
            event.preventDefault();
            return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = doc.activeElement;
        const inside = Boolean(active && panel.contains(active));
        if (event.shiftKey && (!inside || active === first)) {
            event.preventDefault();
            last.focus();
        } else if (!inside || active === last) {
            // A detached row drops focus to <body>; pull it back into the live
            // dialog instead of letting Tab wander into the page behind it.
            event.preventDefault();
            first.focus();
        }
    }
    // Listen on the document, not just the panel: when a re-render detaches the
    // focused control the browser moves focus to <body>, so the Tab keydown is
    // dispatched there and would never reach a panel-scoped listener.
    doc.addEventListener('keydown', onKeydown);
    return () => {
        doc.removeEventListener('keydown', onKeydown);
        // Sibling dialogs only restore focus to a still-connected, visible
        // opener. A re-render can detach the captured opener while the panel
        // is open; focusing it then drops keyboard focus to <body>. Guard the
        // opener the same way and fall back to a live control in the body.
        let target = previous;
        if (!isFocusReturnTarget(target, doc)) target = defaultFocusFallback(doc, selector);
        if (target && typeof target.focus === 'function') target.focus();
    };
}

/**
 * Roving tabindex for a tablist: one Tab stop, arrow keys move between tabs.
 * Returns a detach function.
 */
export function rovingTabindex(container, doc = globalThis.document) {
    void doc;
    const tabs = Array.from(container.querySelectorAll('[role="tab"], .plexisum-sheet-tab'));
    if (!tabs.length) return () => {};
    let active = Math.max(0, tabs.findIndex((tab) => (
        tab.classList.contains('is-active') || tab.getAttribute('aria-selected') === 'true'
    )));
    function setActive(index) {
        active = (index + tabs.length) % tabs.length;
        tabs.forEach((tab, i) => {
            tab.tabIndex = i === active ? 0 : -1;
        });
        tabs[active].focus();
        tabs[active].click();
    }
    tabs.forEach((tab, index) => { tab.tabIndex = index === active ? 0 : -1; });
    function onKeydown(event) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            event.preventDefault();
            setActive(active + 1);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            event.preventDefault();
            setActive(active - 1);
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            setActive(event.key === 'Home' ? 0 : tabs.length - 1);
        }
    }
    container.addEventListener('keydown', onKeydown);
    return () => container.removeEventListener('keydown', onKeydown);
}

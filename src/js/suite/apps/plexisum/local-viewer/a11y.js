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
        if (previous && typeof previous.focus === 'function') previous.focus();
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

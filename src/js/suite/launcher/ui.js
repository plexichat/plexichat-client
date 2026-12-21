// Suite launcher DOM helpers: element lookup, status text, and app-card state.

import { showElementLoading, hideElementLoading } from '../../ui/dom-loading.js';
import { PLEXISUITE_APP_MANIFESTS, getSuiteAppManifest } from '../registry/app-manifests.js';
import { state, searchGate } from './state.js';

export function elements() {
    return {
        shell: document.getElementById('plexisuite-shell'),
        chat: document.querySelector('.main-content'),
        launcherButton: document.getElementById('plexisuite-home-btn'),
        switcherButton: document.getElementById('plexisuite-switcher-btn'),
        switcher: document.getElementById('plexisuite-switcher'),
        content: document.getElementById('plexisuite-content'),
        hero: document.getElementById('plexisuite-hero'),
        title: document.getElementById('plexisuite-title'),
        subtitle: document.getElementById('plexisuite-subtitle'),
        breadcrumb: document.getElementById('plexisuite-breadcrumb'),
        appGrid: document.getElementById('plexisuite-app-grid'),
        appStatus: document.getElementById('plexisuite-app-status'),
        jumpSection: document.getElementById('plexisuite-jump-section'),
        jumpGrid: document.getElementById('plexisuite-jump-grid'),
        jumpStatus: document.getElementById('plexisuite-jump-status'),
        recentGrid: document.getElementById('plexisuite-recent-grid'),
        recentSection: document.getElementById('plexisuite-recent-section'),
        recentTitle: document.getElementById('plexisuite-recent-title'),
        recentStatus: document.getElementById('plexisuite-recent-status'),
        search: document.getElementById('plexisuite-search'),
        createButton: document.getElementById('plexisuite-create-btn'),
        pinnedGrid: document.getElementById('plexisuite-pinned-grid'),
        pinnedStatus: document.getElementById('plexisuite-pinned-status'),
        sharedGrid: document.getElementById('plexisuite-shared-grid'),
        sharedStatus: document.getElementById('plexisuite-shared-status'),
        activityGrid: document.getElementById('plexisuite-activity-grid'),
        activityStatus: document.getElementById('plexisuite-activity-status'),
    };
}

export function cancelSearchDebounce() {
    searchGate.cancel();
}

export function setContainerLoading(container, loading, message) {
    if (!container) return;
    container.setAttribute('aria-busy', String(loading));
    if (loading) {
        showElementLoading(container, message);
    } else {
        hideElementLoading(container);
    }
}

/**
 * Capture keyboard focus held by a grid card before a search landing
 * rebuilds the grid. The landing wipes the container (loading spinner,
 * then fresh cards), which detaches a card the user Tabbed or arrowed
 * onto during the debounce/flight window and dumps focus on <body>.
 * Callers park focus on the search field that owns the grid while the
 * rows are gone, then restore it with restoreGridCardFocus once fresh
 * cards land. Focus outside the grid (or on a non-card control inside
 * it) is never captured, so it is never stolen or moved.
 *
 * @param {HTMLElement} container the results grid
 * @returns {{itemId: string, wasCard: boolean}|null}
 */
export function captureGridCardFocus(container) {
    const active = (typeof document !== 'undefined') ? document.activeElement : null;
    if (!container || !active || active === document.body
        || typeof container.contains !== 'function' || !container.contains(active)) {
        return null;
    }
    const card = (typeof active.closest === 'function')
        ? active.closest('[data-item-id]')
        : null;
    if (!card || !container.contains(card)) return null;
    return {
        itemId: String(card.dataset?.itemId ?? ''),
        wasCard: active === card,
    };
}

/**
 * Restore focus captured by captureGridCardFocus onto the fresh card for
 * the same item. A role=option card also retakes the roving tab stop
 * (siblings -1), mirroring the file-manager keyboard contract; plain
 * button cards keep their native tab order. Returns false (focus stays
 * parked on the search field) when the item is gone from the new rows.
 *
 * @param {HTMLElement} container the results grid
 * @param {{itemId: string, wasCard: boolean}|null} captured
 * @returns {boolean} whether focus was restored
 */
export function restoreGridCardFocus(container, captured) {
    if (!container || !captured || !captured.itemId) return false;
    const cards = Array.from(container.querySelectorAll?.('[data-item-id]') || []);
    const card = cards.find((node) => String(node.dataset?.itemId ?? '') === captured.itemId);
    if (!card) return false;
    let target = card;
    if (!captured.wasCard) {
        target = card.querySelector('.plexistash-file-main, .plexisuite-card-main')
            || card.querySelector('button, input, [tabindex]')
            || card;
    }
    if (card.getAttribute?.('role') === 'option') {
        cards.filter((node) => node.getAttribute?.('role') === 'option')
            .forEach((node) => { node.tabIndex = node === card ? 0 : -1; });
    } else if (target === card && card.tagName !== 'BUTTON') {
        // A non-button card (e.g. an article) only takes programmatic
        // focus; -1 keeps it out of the tab order.
        card.tabIndex = -1;
    }
    if (typeof target.focus !== 'function') return false;
    target.focus();
    return true;
}

let sumUniverWarm = false;

// Warm the lazy Univer renderer chunk so the first PlexiSum workbook open
// doesn't pay the code-split chunk load. Prefers idle time after the suite
// home renders, but a deep link straight into a plexisum workbook calls with
// `immediate` so the chunk starts loading during the domain-home fetch
// instead of waiting for idle. Fire-and-forget: if the prefetch fails
// (offline, blocked), the workspace's own dynamic import still loads the
// chunk on demand.
export function warmSumUniverChunk({ immediate = false } = {}) {
    if (sumUniverWarm || typeof document === 'undefined') return;
    const plexisum = state.apps.find((app) => app.id === 'plexisum');
    if (!plexisum || !isAppOpenable(plexisum)) return;
    sumUniverWarm = true;
    const load = () => {
        import('../apps/plexisum/univer-renderer.js')
            .then((module) => module.preloadUniverRenderer?.())
            .catch(() => {
                // Best-effort prefetch only.
            });
    };
    if (immediate) {
        load();
        return;
    }
    const schedule = window.requestIdleCallback || ((cb) => window.setTimeout(cb, 300));
    schedule(load);
}

export function setStatus(element, message, role = 'status') {
    if (!element) return;
    // Every caller owns a retained live region (the launcher status spans are
    // role=status/aria-live=polite). Assigning identical text still replaces
    // the region's text node, which makes assistive tech re-announce the same
    // result on every re-render of an unchanged surface (WCAG 4.1.3), so only
    // paint when the copy or the role actually changes.
    const text = String(message ?? '');
    if (element.textContent !== text) element.textContent = text;
    const currentRole = typeof element.getAttribute === 'function'
        ? element.getAttribute('role')
        : role;
    if (currentRole !== role) element.setAttribute('role', role);
}

export function normalizeApps(serverApps, offlineFallback = false) {
    const catalog = Array.isArray(serverApps) ? serverApps : [];
    const serverAppIds = new Set(catalog.map((app) => app?.id).filter(Boolean));
    const byId = new Map(
        PLEXISUITE_APP_MANIFESTS.map((manifest) => [manifest.id, { ...manifest }]),
    );

    for (const serverApp of catalog) {
        const local = byId.get(serverApp.id) || {};
        byId.set(serverApp.id, { ...local, ...serverApp });
    }

    return PLEXISUITE_APP_MANIFESTS.map((manifest) => {
        const app = byId.get(manifest.id) || { ...manifest };
        return {
            ...manifest,
            ...app,
            availability: app.availability || (
                offlineFallback
                    ? (
                        manifest.id === 'plexichat' || manifest.offlineReady === true
                            ? (manifest.id === 'plexichat' ? 'available' : 'offline')
                            : 'unavailable'
                    )
                    : (serverAppIds.has(manifest.id) ? 'available' : 'unavailable')
            ),
        };
    });
}

export function safeIconName(icon) {
    const value = String(icon || 'squares-four').replace(/^ph-/, '');
    return /^[a-z0-9-]+$/.test(value) ? value : 'squares-four';
}

export function createIcon(icon, className = '') {
    const element = document.createElement('i');
    element.className = `ph ph-${safeIconName(icon)}${className ? ` ${className}` : ''}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
}

export function appAvailabilityLabel(app) {
    if (app.availability === 'contract_only') return 'Backend contract in progress';
    if (app.availability === 'offline') return 'Using local app catalog';
    const state = app.capabilityState;
    // Evaluation mode is surfaced ONCE per surface by the suite-home notice
    // (see syncEvaluationNotice), not repeated under every app card.
    if (app.availability && app.availability !== 'available') {
        // Surface the server's reason (license vs config) instead of a bare
        // "Unavailable" so users and admins know what to do.
        if (state && state.message) return state.message;
        if (state && state.state === 'disabled_by_license') return 'Requires a license';
        if (state && state.state === 'disabled_by_config') return 'Disabled by server configuration';
        return 'Unavailable';
    }
    return app.id === 'plexichat' ? 'Core app' : 'Ready to explore';
}

export function isEvaluationApp(app) {
    return app?.availability === 'evaluation'
        || app?.capabilityState?.state === 'evaluation';
}

/**
 * Render the evaluation-mode notice exactly once for the suite surface: a
 * single subtle line at the bottom of the suite content, shown only while at
 * least one app is running in evaluation mode. Replaces the per-card labels,
 * app descriptions, and banners that previously repeated this copy.
 */
export function syncEvaluationNotice() {
    const content = document.getElementById('plexisuite-content');
    if (!content) return;
    let notice = document.getElementById('plexisuite-eval-note');
    const anyEvaluation = state.apps.some(isEvaluationApp);
    if (!anyEvaluation) {
        notice?.remove();
        return;
    }
    if (!notice) {
        notice = document.createElement('p');
        notice.id = 'plexisuite-eval-note';
        notice.className = 'plexisuite-eval-note';
        notice.setAttribute('role', 'note');
        content.appendChild(notice);
    }
    notice.textContent = 'Some apps are running in evaluation mode — content auto-expires.';
}

export function isAppOpenable(app) {
    if (!app) return false;
    if (app.availability === 'available') return true;
    // Evaluation mode is usable (ephemeral), so it must open. The server
    // normally folds it into ``available``, but older/edge responses may still
    // surface ``evaluation`` directly.
    if (
        app.availability === 'evaluation' ||
        app.capabilityState?.state === 'evaluation'
    ) {
        return true;
    }
    // A server may report an offline-capable app, but that does not mean this
    // client has a usable local workspace. Keep that decision local and
    // explicit so Stash/Sum do not become clickable without their backend.
    const localManifest = getSuiteAppManifest(app.id);
    return app.availability === 'offline' && localManifest?.offlineReady === true;
}


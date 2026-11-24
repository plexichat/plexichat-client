/**
 * Message search - accessible result-count announcements.
 *
 * updateResults()/renderSearchResults() rewrite #search-results (a plain div)
 * with no live region and no toast, so screen-reader users are never told how
 * many messages a search returned. This module mirrors the count into ONE
 * persistent, visually-hidden polite live region, following the typing-status
 * pattern in message-ui.js and the other *-live-status.js helpers.
 *
 * Keeping the region empty after an account switch prevents a previous
 * account's result count from being read out after a switch.
 *
 * @module modules/messages/search-live-status
 */

export const SEARCH_LIVE_REGION_ID = 'search-results-live-region';

let _owner;

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

/** Identity scope for the announcement: signed-in user else stored marker. */
function searchOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state?.currentUser?.id
            ?? state?.currentUser?.user_id
            ?? globalThis.localStorage?.getItem?.('plexichat-active-user-id');
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/** Localizable, screen-reader-friendly count copy. */
function formatCount(count) {
    const value = Math.max(0, Math.trunc(Number(count) || 0));
    if (value === 0) return 'No results';
    return `${value} result${value === 1 ? '' : 's'}`;
}

/** Find or create the single, persistent visually-hidden search region. */
export function ensureSearchLiveRegion(documentRef = currentDocument()) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(SEARCH_LIVE_REGION_ID);
    if (region) return region;
    const container = documentRef.getElementById('search-results');
    if (!container || !container.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = SEARCH_LIVE_REGION_ID;
    // Existing sr-only utility: visually hidden, no layout/style changes.
    region.className = 'pcx-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    container.parentNode.insertBefore(region, container);
    return region;
}

/** Mirror the count copy into the region; comparing text avoids re-announcing. */
export function announceSearchResults(count, documentRef = currentDocument()) {
    const region = ensureSearchLiveRegion(documentRef);
    if (!region) return false;
    const message = formatCount(count);
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/** Empty the region so a stale count is never read after a switch or clear. */
export function clearSearchResultsStatus(documentRef = currentDocument()) {
    const region = ensureSearchLiveRegion(documentRef);
    if (!region || region.textContent === '') return false;
    region.textContent = '';
    return true;
}

/**
 * Fail-closed account-switch seam, matching the other live-status helpers.
 * Observe the owner on every render; only an actual identity change clears
 * the region. Registered on window so app/lifecycle.js can drive it; the
 * renderer also calls it at point of use when the shared hook is unavailable.
 */
export function syncSearchResultsOwner(owner = searchOwner(), documentRef = currentDocument()) {
    if (owner === _owner) return owner;
    const hadOwner = _owner !== undefined;
    _owner = owner;
    if (hadOwner) clearSearchResultsStatus(documentRef);
    return owner;
}

if (typeof window !== 'undefined' && window.addEventListener) {
    window.syncSearchResultsOwner = syncSearchResultsOwner;
}

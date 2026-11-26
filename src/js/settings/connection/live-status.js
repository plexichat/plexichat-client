/**
 * Settings Connection - accessible status announcements.
 *
 * checkConnection() rewrites #connection-status-text silently (Checking... /
 * Disconnected - ... / Connected - Server version: ...), so assistive tech is
 * never told whether a connection check succeeded or failed. This module
 * mirrors the same localizable copy into ONE persistent, visually-hidden
 * polite live region, following the typing-status pattern in
 * modules/messages/message-ui.js.
 *
 * Keeping the region empty after an account switch prevents a previous
 * account's connection status from being read out after a switch.
 *
 * @module settings/connection/live-status
 */

export const CONNECTION_LIVE_REGION_ID = 'connection-live-region';

let _owner;

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

/** Identity scope for the announcement: signed-in user else stored marker. */
function connectionOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state?.currentUser?.id
            ?? globalThis.localStorage?.getItem?.('plexichat-active-user-id');
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/** Find or create the single, persistent visually-hidden connection region. */
export function ensureConnectionLiveRegion(documentRef = currentDocument()) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(CONNECTION_LIVE_REGION_ID);
    if (region) return region;
    const statusText = documentRef.getElementById('connection-status-text');
    if (!statusText || !statusText.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = CONNECTION_LIVE_REGION_ID;
    // Existing sr-only utility: visually hidden, no layout/style changes.
    region.className = 'pcx-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    statusText.parentNode.insertBefore(region, statusText);
    return region;
}

/** Mirror status copy into the region; comparing text avoids re-announcing. */
export function announceConnectionStatus(text, documentRef = currentDocument()) {
    const region = ensureConnectionLiveRegion(documentRef);
    if (!region) return false;
    const message = typeof text === 'string' ? text : '';
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/** Empty the region so a stale status is never read after an account switch. */
export function clearConnectionStatus(documentRef = currentDocument()) {
    const region = ensureConnectionLiveRegion(documentRef);
    if (!region || region.textContent === '') return false;
    region.textContent = '';
    return true;
}

/**
 * Fail-closed account-switch seam, matching the settings owner seams. Observe
 * the owner on every check; only an actual identity change clears the region.
 * Registered on window so app/lifecycle.js can drive it; checkConnection()
 * also calls it at point of use when the shared hook is unavailable.
 */
export function syncConnectionStatusLiveOwner(owner = connectionOwner(), documentRef = currentDocument()) {
    if (owner === _owner) return owner;
    const hadOwner = _owner !== undefined;
    _owner = owner;
    if (hadOwner) clearConnectionStatus(documentRef);
    return owner;
}

if (typeof window !== 'undefined' && window.addEventListener) {
    window.syncConnectionStatusLiveOwner = syncConnectionStatusLiveOwner;
}

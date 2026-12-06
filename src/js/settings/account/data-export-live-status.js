/**
 * Settings Account - Data Export outcome announcements.
 *
 * The DSAR request form writes failure copy into #data-export-error purely by
 * setting textContent (rate limited / wrong password / network error), so
 * assistive tech is never told that an async export request failed. This
 * module mirrors the same localizable copy into ONE persistent, visually
 * hidden polite live region, following the connection-status and
 * transcript-export patterns.
 *
 * Keeping the region empty after an account switch prevents a previous
 * account's export outcome from being read out after a switch.
 *
 * @module settings/account/data-export-live-status
 */

export const DATA_EXPORT_LIVE_REGION_ID = 'data-export-live-region';

let _owner;

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

/** Identity scope for the announcement: signed-in user else stored marker. */
function dataExportOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state?.currentUser?.id
            ?? globalThis.localStorage?.getItem?.('plexichat-active-user-id');
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/** Find or create the single, persistent visually-hidden export region. */
export function ensureDataExportLiveRegion(documentRef = currentDocument()) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(DATA_EXPORT_LIVE_REGION_ID);
    if (region) return region;
    const anchor = documentRef.getElementById('data-export-error')
        || documentRef.getElementById('data-export-form')
        || documentRef.getElementById('data-export-modal');
    if (!anchor || !anchor.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = DATA_EXPORT_LIVE_REGION_ID;
    // Existing sr-only utility: visually hidden, no layout/style changes.
    region.className = 'pcx-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    anchor.parentNode.insertBefore(region, anchor);
    return region;
}

/** Mirror export copy into the region; comparing text avoids re-announcing. */
export function announceDataExportStatus(text, documentRef = currentDocument()) {
    const region = ensureDataExportLiveRegion(documentRef);
    if (!region) return false;
    const message = typeof text === 'string' ? text : '';
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/** Empty the region so a stale outcome is never read after an account switch. */
export function clearDataExportStatus(documentRef = currentDocument()) {
    const region = ensureDataExportLiveRegion(documentRef);
    if (!region || region.textContent === '') return false;
    region.textContent = '';
    return true;
}

/**
 * Fail-closed account-switch seam, matching the settings owner seams. Observe
 * the owner at the point of use; only an actual identity change clears the
 * region. Registered on window for a shared reconciliation hook; the export
 * handler also calls it directly when that hook is unavailable.
 */
export function syncDataExportLiveOwner(owner = dataExportOwner(), documentRef = currentDocument()) {
    if (owner === _owner) return owner;
    const hadOwner = _owner !== undefined;
    _owner = owner;
    if (hadOwner) clearDataExportStatus(documentRef);
    return owner;
}

if (typeof window !== 'undefined' && window.addEventListener) {
    window.syncDataExportLiveOwner = syncDataExportLiveOwner;
}

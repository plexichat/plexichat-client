/**
 * PlexiScribe - save / sync status announcements.
 *
 * updateStatusBar() rebuilds the status bar with innerHTML on every save
 * transition, so the inline aria-live span is destroyed and recreated before
 * assistive tech can observe a text mutation (Saved -> Saving... -> Saved /
 * Save failed). Mirror the same visible copy into ONE persistent, visually
 * hidden polite live region that survives those re-renders.
 *
 * @module plexiscribe/save-live-status
 */

export const SAVE_LIVE_REGION_ID = 'plexiscribe-save-live-region';

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

/** Find or create the single, persistent visually-hidden save-status region. */
export function ensureSaveLiveRegion(documentRef = currentDocument(), anchor = null) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(SAVE_LIVE_REGION_ID);
    if (region) return region;
    const target = anchor || documentRef.querySelector?.('.plexiscribe-statusbar');
    if (!target || !target.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = SAVE_LIVE_REGION_ID;
    // Existing sr-only utility: visually hidden, no layout/style changes.
    region.className = 'pcx-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    target.parentNode.insertBefore(region, target);
    return region;
}

/** Mirror save-state copy into the region; comparing text avoids re-announcing. */
export function announceSaveStatus(text, documentRef = currentDocument(), anchor = null) {
    const region = ensureSaveLiveRegion(documentRef, anchor);
    if (!region) return false;
    const message = typeof text === 'string' ? text : '';
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/** Empty the region so a stale save state is never read on reopen. */
export function clearSaveStatus(documentRef = currentDocument()) {
    const region = ensureSaveLiveRegion(documentRef);
    if (!region || region.textContent === '') return false;
    region.textContent = '';
    return true;
}

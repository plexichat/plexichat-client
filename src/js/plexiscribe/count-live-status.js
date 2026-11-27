/**
 * PlexiScribe - word / character count presentation and announcements.
 *
 * updateStatusBar() rebuilds the status strip with a single innerHTML
 * assignment whenever a painted value changes. An inline aria-live node would
 * be torn down and recreated before assistive tech could observe the text
 * mutation, so each count span carries a named status label that is rewritten
 * in the same template as its visible text, and the combined count is mirrored
 * into ONE persistent, visually hidden polite live region that survives the
 * rebuild. All values are normalized scalars -- no DOM deep-diff needed.
 *
 * @module plexiscribe/count-live-status
 */

export const COUNT_LIVE_REGION_ID = 'plexiscribe-count-live-region';

function normalizeCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/** Accessible name for the visible word count; mirrors its painted text. */
export function wordCountLabel(value) {
    return normalizeCount(value) + ' words';
}

/** Accessible name for the visible character count; mirrors its painted text. */
export function charCountLabel(value) {
    return normalizeCount(value) + ' chars';
}

/** Copy mirrored into the persistent polite live region on count changes. */
export function countAnnouncement(wordCount, charCount) {
    return normalizeCount(wordCount) + ' words, ' + normalizeCount(charCount) + ' characters';
}

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

/** Find or create the single, persistent, visually-hidden count region. */
export function ensureCountLiveRegion(documentRef = currentDocument(), anchor = null) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(COUNT_LIVE_REGION_ID);
    if (region) return region;
    const target = anchor || documentRef.querySelector?.('.plexiscribe-statusbar');
    if (!target || !target.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = COUNT_LIVE_REGION_ID;
    // Existing sr-only utility: visually hidden, no layout/style changes.
    region.className = 'pcx-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    target.parentNode.insertBefore(region, target);
    return region;
}

/** Mirror the current counts; comparing text avoids re-announcing unchanged ticks. */
export function announceCount(wordCount, charCount, documentRef = currentDocument(), anchor = null) {
    const region = ensureCountLiveRegion(documentRef, anchor);
    if (!region) return false;
    const message = countAnnouncement(wordCount, charCount);
    if (region.textContent !== message) region.textContent = message;
    return true;
}

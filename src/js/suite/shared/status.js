/**
 * Suite-wide polite status announcements.
 *
 * A single live region exists for the whole shell so app switches, commands
 * and search counts reach assistive technology through one predictable
 * channel. Presentation detail (toasts, banners) stays elsewhere.
 */

export const SUITE_LIVE_REGION_ID = 'suite-live-status';

let clearTimer = null;

/**
 * Find or create the live region.
 *
 * @returns {HTMLElement|null}
 */
export function ensureLiveRegion({
    doc = typeof document !== 'undefined' ? document : null,
    id = SUITE_LIVE_REGION_ID,
} = {}) {
    if (!doc) return null;
    let region = doc.getElementById(id);
    if (region) return region;
    if (!doc.body) return null;
    region = doc.createElement('div');
    region.id = id;
    region.className = 'suite-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    doc.body.appendChild(region);
    return region;
}

/**
 * Publish a status message to the suite live region.
 *
 * @param {string} message
 * @param {{politeness?: 'polite'|'assertive', clearAfter?: number,
 *   doc?: Document, region?: HTMLElement}} options
 * @returns {boolean} false when no live region could be resolved
 */
export function announceSuiteStatus(message, {
    politeness = 'polite',
    clearAfter = 0,
    doc = typeof document !== 'undefined' ? document : null,
    region = null,
} = {}) {
    const target = region || ensureLiveRegion({ doc });
    if (!target) return false;
    const level = politeness === 'assertive' ? 'assertive' : 'polite';
    target.setAttribute('aria-live', level);
    target.setAttribute('role', level === 'assertive' ? 'alert' : 'status');
    // Clear first so repeated identical messages still fire a DOM mutation.
    target.textContent = '';
    target.textContent = String(message || '');
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = null;
    if (clearAfter > 0 && typeof setTimeout === 'function') {
        clearTimer = setTimeout(() => {
            if (target.textContent === String(message || '')) target.textContent = '';
            clearTimer = null;
        }, clearAfter);
    }
    return true;
}

/** Empty the region and cancel any pending auto-clear. */
export function clearSuiteStatus({ doc = typeof document !== 'undefined' ? document : null, region = null } = {}) {
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = null;
    const target = region || ensureLiveRegion({ doc });
    if (target) target.textContent = '';
}

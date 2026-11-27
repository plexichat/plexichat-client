/**
 * Shared, bounded date formatter for PlexiStash share-grant expiry rows.
 *
 * renderShareBody() renders one row per share grant, and the share panel
 * re-renders the whole list whenever it opens or a grant is added/revoked.
 * Each row used to call `new Date(Number(grant.expires_at)).toLocaleString()`
 * directly, which constructs a fresh Intl.DateTimeFormat per row per render.
 * The label is a pure function of the instant plus the runtime locale, so the
 * immutable formatter lives in ui/format.js's bounded LRU. Each row still
 * passes its own instant to .format(), so no row can show another row's date.
 */
import { getDateTimeFormatter } from '../../../ui/format.js';

export const STASH_SHARE_EXPIRY_FORMAT_KIND = 'plexistash-share-expiry';

// ECMA-402 ToDateTimeOptions("date", "any"): a bare toLocaleString() fills in
// these seven fields as "numeric", keeping output byte-identical in every locale.
export const STASH_SHARE_EXPIRY_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/**
 * Format a grant's expiry timestamp exactly as the old row-local call did.
 * Intl.DateTimeFormat#format throws on an Invalid Date while toLocaleString()
 * returned the literal "Invalid Date"; keep that legacy output so a malformed
 * API value cannot break the share-panel render loop.
 * @param {number|string} value Unix ms (or numeric string).
 * @returns {string}
 */
export function formatStashGrantExpiry(value) {
    const date = new Date(Number(value));
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return getDateTimeFormatter(
        STASH_SHARE_EXPIRY_FORMAT_KIND,
        STASH_SHARE_EXPIRY_FORMAT_OPTIONS,
    ).format(date);
}

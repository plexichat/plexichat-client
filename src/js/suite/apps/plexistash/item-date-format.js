/**
 * Shared, bounded date formatter for PlexiStash home grid/list item rows.
 *
 * stashItemMetaLine() builds a "type · size · modified" summary for every
 * file row. It used to call `new Date(modifiedAt).toLocaleDateString()` directly,
 * which constructs a fresh Intl.DateTimeFormat for each row on every re-render
 * (search keystroke, refresh, filter change, selection change). The label is a
 * pure function of the instant plus the runtime locale, so the immutable
 * formatter lives in ui/format.js's bounded LRU. Each row still passes its own
 * timestamp to .format(), so no row can ever display another row's date.
 */
import { getDateTimeFormatter } from '../../../ui/format.js';

export const STASH_ITEM_DATE_FORMAT_KIND = 'plexistash-item-date';

// ECMA-402 ToDateTimeOptions("date"): a bare toLocaleDateString() fills in
// these three fields as "numeric", keeping output byte-identical in every locale.
export const STASH_ITEM_DATE_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
});

/**
 * Format a Stash item's modified timestamp with the shared bounded formatter.
 * Intl.DateTimeFormat#format throws on an Invalid Date while toLocaleDateString()
 * returned the literal "Invalid Date"; keep that legacy output so a malformed
 * API value cannot break the grid render loop.
 * @param {number|string} value
 * @returns {string}
 */
export function formatStashItemDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return getDateTimeFormatter(STASH_ITEM_DATE_FORMAT_KIND, STASH_ITEM_DATE_FORMAT_OPTIONS).format(date);
}

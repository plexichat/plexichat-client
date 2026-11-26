// Shared bounded formatter for PlexiSuite home/feed/jump card date labels.
//
// Every card used to call `new Date(...).toLocaleDateString()` directly inside
// its render loop, constructing a fresh Intl.DateTimeFormat for each card on
// every re-render (search keystroke, refresh, selection change). The label is a
// pure function of the instant plus the runtime locale, so reusing ui/format.js's
// bounded formatter cache is safe: only the immutable formatter is cached, the
// date value is passed to .format() on every call. The options below are the
// ECMA-402 ToDateTimeOptions fill-in for a bare toLocaleDateString(), keeping
// the emitted text byte-for-byte identical in every locale.
import { getDateTimeFormatter } from '../../ui/format.js';

export const SUITE_CARD_DATE_FORMAT_KIND = 'plexisuite-card-date';
export const SUITE_CARD_DATE_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
});

/** Format a card timestamp with the shared bounded date formatter. */
export function formatSuiteCardDate(value) {
    const date = new Date(value);
    // Intl.DateTimeFormat#format throws on an Invalid Date while
    // toLocaleDateString() returned the literal "Invalid Date". Keep that
    // legacy output so a malformed API value cannot break the render loop.
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return getDateTimeFormatter(SUITE_CARD_DATE_FORMAT_KIND, SUITE_CARD_DATE_FORMAT_OPTIONS)
        .format(date);
}

/**
 * Accessible count label for friend-list section headers.
 *
 * The friends sidebar renders "Incoming Requests — 3" / "Outgoing Requests —
 * 2" as plain header text. The trailing numeral is the only signal that a new
 * request arrived, yet it is painted as bare text with no accessible name of
 * its own and no live-region semantics, so a screen-reader user is never told
 * the count changed. The header is rebuilt on every roster change, so its name
 * and visible text are both derived here from the same normalized count: they
 * cannot drift apart on an update path.
 *
 * Dependency-free and DOM-free so the label is unit-testable under bare Node.
 */

/** Coerce a derived section size to a finite, non-negative integer. */
export function normalizeSectionCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Human-readable section header label, e.g. "Incoming Requests — 3".
 *
 * @param {string} title Section title.
 * @param {number|string} count Section item count.
 * @returns {string}
 */
export function friendSectionCountLabel(title, count) {
    const safeTitle = title === null || title === undefined ? '' : String(title);
    return `${safeTitle} — ${normalizeSectionCount(count)}`;
}

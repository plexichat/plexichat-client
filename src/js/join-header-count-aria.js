/**
 * Active-Joins header chip: the painted counter and the chip's accessible
 * name must never diverge.
 *
 * The chip is a retained node -- addJoinHeaderIcon() used to return early
 * once it existed, and addJoinIndicators() runs on every roster change. The
 * visible number, the glyph title and the chip name are therefore rewritten
 * together from one normalized count on every path (WCAG 4.1.2 / 4.1.3).
 * Pure scalars except for the small attribute-sync helper; no DOM diff.
 */

/** Coerce an untrusted active-join count to a finite, non-negative integer. */
export function normalizeJoinCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name for the retained chip, mirroring the painted count. */
export function joinHeaderLabel(value) {
  return `Open Join connections (${normalizeJoinCount(value)} active)`;
}

/** Tooltip title for the chip glyph, derived from the same count. */
export function joinHeaderTitle(value) {
  return `${normalizeJoinCount(value)} active Joins`;
}

/**
 * Repaint a retained chip from one count. Every field is rewritten, so an
 * update arriving after first paint cannot leave a stale number or name.
 * @returns {boolean} false when no chip node was supplied
 */
export function syncJoinHeaderCount(icon, value) {
  if (!icon) return false;
  const count = normalizeJoinCount(value);
  const badge = typeof icon.querySelector === 'function'
    ? icon.querySelector('.Join-count') : null;
  if (badge) {
    // The badge is a retained polite status region and addJoinIndicators()
    // resyncs it on every roster change. Repainting identical text still
    // replaces the region's text node, so an unchanged count would be
    // re-announced on every presence/member update; gate the paint like the
    // sibling Joined-members count does.
    const text = String(count);
    if (badge.textContent !== text) badge.textContent = text;
    badge.setAttribute('aria-label', joinHeaderLabel(count));
  }
  const glyph = typeof icon.querySelector === 'function'
    ? icon.querySelector('i') : null;
  if (glyph && typeof glyph.setAttribute === 'function') {
    glyph.setAttribute('title', joinHeaderTitle(count));
  }
  icon.setAttribute('aria-label', joinHeaderLabel(count));
  return true;
}

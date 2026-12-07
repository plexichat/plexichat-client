/**
 * PlexiScript debugger breakpoint-count chip.
 *
 * The retained ".breakpoint-chip" in the debugger status bar was painted with
 * a bare textContent assignment: a sighted user saw "N breakpoints" change,
 * but assistive tech got no role, no accessible name and no live region. The
 * node is reused across every breakpoint toggle, so a name baked into the
 * creation path alone would go stale on later updates. Keeping the painted
 * text and its accessible name in one helper means all update paths announce
 * exactly what they show (WCAG 4.1.2 / 4.1.3). Pure scalars plus one
 * attribute-sync helper; no DOM deep-diff.
 */

/** Coerce an untrusted breakpoint count to a finite, non-negative integer. */
export function normalizeBreakpointCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name mirroring the painted "N breakpoint(s)" text. */
export function breakpointCountLabel(value) {
  const count = normalizeBreakpointCount(value);
  return count + ' breakpoint' + (count === 1 ? '' : 's');
}

/**
 * Paint the retained chip, its name and its status semantics in one call.
 * @returns {boolean} false when no chip node was supplied
 */
export function syncBreakpointCount(chip, value) {
  if (!chip) return false;
  const label = breakpointCountLabel(value);
  chip.textContent = label;
  if (typeof chip.setAttribute === 'function') {
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-live', 'polite');
    chip.setAttribute('aria-label', label);
  }
  return true;
}

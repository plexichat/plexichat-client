/**
 * PlexiBoard operation-history "N/M" counter.
 *
 * The ".plexiboard-history-count" step counter is retained across undo/redo:
 * renderHistoryPanel() creates it and updateHistoryPanel() repaints the same
 * node on every cursor move. It was painted with a bare textContent assignment
 * and had no role, no accessible name and no live region, so a sighted user saw
 * the step change while assistive tech got nothing -- and a name baked into the
 * creation path alone would go stale on every update. Keeping the painted text
 * and its name/live semantics in one helper means both paths announce exactly
 * what they show (WCAG 4.1.2 / 4.1.3). Pure scalars plus one attribute-sync
 * helper; no DOM deep-diff.
 */

/** Coerce an untrusted count/cursor to a finite, non-negative integer. */
export function normalizeHistoryCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 1-based step painted by the counter (a -1 / empty cursor paints step 1). */
export function historyStep(cursor) {
  return Math.max(0, normalizeHistoryCount(cursor)) + 1;
}

/** Painted "step/total" glyphs, preserved verbatim from the original markup. */
export function historyCountText(cursor, total) {
  return historyStep(cursor) + '/' + normalizeHistoryCount(total);
}

/** Accessible name that explains the otherwise opaque "N/M" glyphs. */
export function historyCountLabel(cursor, total) {
  const size = normalizeHistoryCount(total);
  return size === 0 ? 'No operations recorded' : 'Operation ' + historyStep(cursor) + ' of ' + size;
}

/** Paint the retained counter's text, name and status semantics in one call. */
export function syncHistoryCount(node, cursor, total) {
  if (!node) return false;
  node.textContent = historyCountText(cursor, total);
  if (typeof node.setAttribute === 'function') {
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    node.setAttribute('aria-label', historyCountLabel(cursor, total));
  }
  return true;
}

/**
 * PlexiBoard home section count (the bare numeral beside "Recent boards",
 * "Pinned boards" and "Shared with me").
 *
 * renderBoardSection() builds each section head from an <h3> plus a retained
 * count span. That span was painted as a bare numeral via the el() helper:
 * no role, no accessible name and no live-region semantics. A sighted user saw
 * how many boards the section held, but assistive tech heard only an orphan
 * number. One helper derives the painted text, its accessible name and the
 * live semantics from the same normalized count, so what is announced is
 * always what is shown (WCAG 4.1.2 / 4.1.3). Pure scalars plus one
 * attribute-sync helper; no DOM deep-diff.
 */

/** Coerce an untrusted section count to a finite, non-negative integer. */
export function normalizeSectionCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name mirroring the painted count for a named board section. */
export function sectionCountLabel(label, count) {
  const name = typeof label === 'string' && label.trim() ? label.trim() : 'Boards';
  return `${normalizeSectionCount(count)} ${name}`;
}

/**
 * Paint the retained section-count node and keep its name/live semantics in
 * sync with the visible number.
 * @returns {boolean} false when no node was supplied
 */
export function syncSectionCount(node, label, count) {
  if (!node) return false;
  const text = String(normalizeSectionCount(count));
  node.textContent = text;
  if (typeof node.setAttribute === 'function') {
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    node.setAttribute('aria-label', sectionCountLabel(label, count));
  }
  return true;
}

export default {
  normalizeSectionCount,
  sectionCountLabel,
  syncSectionCount,
};

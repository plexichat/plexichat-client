/**
 * PlexiBoard board-search result count ("N boards").
 *
 * renderBoardSearchStatus() builds the retained result-count span, and it is
 * the single paint path for the board-search status. The span used to be
 * painted with a bare textContent assignment and only `aria-live="polite"`:
 * no role, no accessible name and no atomic live semantics. A sighted user saw
 * the count change while assistive tech got an opaque live-region string with
 * no status role. Keeping the painted text, its accessible name and the live
 * semantics in one helper means the update path announces exactly what it
 * shows (WCAG 4.1.2 / 4.1.3). Pure scalars plus one attribute-sync helper; no
 * DOM deep-diff.
 */

/** Coerce an untrusted result count to a finite, non-negative integer. */
export function normalizeBoardResultCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name mirroring the painted "N board(s)" result count. */
export function boardResultCountLabel(value) {
  const count = normalizeBoardResultCount(value);
  return `${count} board${count === 1 ? '' : 's'}`;
}

/**
 * Paint the retained result-count node and keep its name/live semantics in
 * sync with the visible number.
 * @returns {boolean} false when no node was supplied
 */
export function syncBoardSearchStatus(node, count) {
  if (!node) return false;
  const label = boardResultCountLabel(count);
  node.textContent = label;
  if (typeof node.setAttribute === 'function') {
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    node.setAttribute('aria-label', label);
  }
  return true;
}

export default {
  normalizeBoardResultCount,
  boardResultCountLabel,
  syncBoardSearchStatus,
};

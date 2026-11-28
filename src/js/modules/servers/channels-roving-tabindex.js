/**
 * Roving tab stop for the channel list rendered by channels.js.
 *
 * createChannelItem() gave every .channel-item tabIndex 0 (N tab stops), and
 * selectChannel() moved the .active class / aria-current without re-deriving
 * the tab stop, so after a selection change the active channel was not the row
 * reached by Tab. Deriving tabIndex from the active flag on both the render
 * and selection paths keeps exactly one channel in the document tab order.
 *
 * Pure scalar helpers, testable with plain object stubs (no happy-dom
 * DOM deep-diff).
 */

/** tabIndex for one row from its active flag. */
export function channelItemTabIndex(isActive) {
  return isActive ? 0 : -1;
}

/**
 * Write tabIndex on every row so exactly one survives a re-render or a
 * selection change.
 * @param {Array<{tabIndex?: number}>} rows plain stubs or DOM rows
 * @param {number} activeIndex active row, or -1 when none is active
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function applyChannelItemTabindex(rows, activeIndex = -1) {
  const list = Array.isArray(rows) ? rows : [];
  const total = list.length;
  const target = total === 0 ? -1
    : (Number.isFinite(activeIndex) && activeIndex >= 0 && activeIndex < total
        ? Math.trunc(activeIndex) : 0);
  list.forEach((row, index) => {
    if (row && typeof row === 'object') row.tabIndex = channelItemTabIndex(index === target);
  });
  return target;
}

/**
 * Roving tabindex for the channel sidebar rows.
 *
 * createChannelItem() handed every channel row tabIndex 0 (N tab stops), and
 * selectChannel() moved the `.active` class without re-deriving the tab stop,
 * so the active channel was not the row Tab actually reached after a
 * selection change or a full sidebar re-render. Deriving the sole tab stop
 * from the active/selected index keeps exactly one channel in the tab order.
 *
 * Pure scalar helpers with no DOM access, so they are testable with plain
 * object stubs (no happy-dom DOM deep-diff).
 */

/**
 * Index of the group's sole tab stop.
 * @param {number} count number of channel rows
 * @param {number} activeIndex active/selected row, or -1 when none is active
 * @returns {number} target index, or -1 for an empty group
 */
export function channelTabStop(count, activeIndex = -1) {
  const total = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (!total) return -1;
  return Number.isFinite(activeIndex) && activeIndex >= 0 && activeIndex < total
    ? Math.trunc(activeIndex)
    : 0;
}

/**
 * Write tabIndex on every row so exactly one survives a re-render.
 * @param {Array<{tabIndex?: number}>} rows plain stubs or DOM rows
 * @param {number} activeIndex
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function applyChannelRovingTabindex(rows, activeIndex = -1) {
  const list = Array.isArray(rows) ? rows : [];
  const target = channelTabStop(list.length, activeIndex);
  list.forEach((row, index) => {
    if (row && typeof row === 'object') row.tabIndex = index === target ? 0 : -1;
  });
  return target;
}

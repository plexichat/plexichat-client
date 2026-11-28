/**
 * Roving tabindex for the PlexiScribe document map (outline) rows.
 *
 * renderOutline() rebuilds every heading row and used to hand each one
 * tabIndex 0, so a map of N headings produced N tab stops. setActive() then
 * moved the visual / aria-current selection but never re-derived the tab
 * stop, so the selected row was not the one Tab actually reached. Deriving
 * the tab stop from the active index keeps exactly one row in the tab order
 * after a re-render; the first row stands in while nothing is active yet.
 *
 * Pure scalar helpers with no DOM access, so they are testable with plain
 * object stubs (no happy-dom DOM deep-diff).
 */

/**
 * Index of the group's sole tab stop.
 * @param {number} count number of rows
 * @param {number} activeIndex active/selected row, or -1 when none is active
 * @returns {number} target index, or -1 for an empty group
 */
export function outlineTabStop(count, activeIndex = -1) {
  const total = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (!total) return -1;
  return Number.isFinite(activeIndex) && activeIndex >= 0 && activeIndex < total
    ? Math.trunc(activeIndex)
    : 0;
}

/**
 * Write tabIndex on every row so exactly one survives the re-render.
 * @param {Array<{tabIndex?: number}>} rows plain stubs or DOM rows
 * @param {number} activeIndex
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function applyOutlineRovingTabindex(rows, activeIndex = -1) {
  const list = Array.isArray(rows) ? rows : [];
  const target = outlineTabStop(list.length, activeIndex);
  list.forEach((row, index) => {
    if (row && typeof row === 'object') row.tabIndex = index === target ? 0 : -1;
  });
  return target;
}

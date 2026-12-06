/**
 * Roving tab stop for the PlexiSum sheet-tab list rendered by grid.js.
 *
 * renderSheetTabs() rebuilt every tab as a native <button> with aria-selected
 * but no tabindex, so every sheet tab stayed in the document tab order (N tab
 * stops) and the click selection path re-rendered without moving the single
 * Tab stop to the active sheet. Deriving tabIndex from the active flag on both
 * the render and the selection paths keeps exactly one sheet tab tabbable.
 *
 * Pure scalar helpers, testable with plain object stubs (no happy-dom
 * DOM deep-diff).
 */

/** tabIndex for one sheet tab from its active flag. */
export function sheetTabTabIndex(isActive) {
  return isActive ? 0 : -1;
}

/**
 * Write tabIndex on every tab so exactly one survives a re-render or a
 * selection change.
 * @param {Array<{tabIndex?: number}>} tabs plain stubs or DOM tabs
 * @param {number} activeIndex active tab, or -1 when none is active
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function applySheetTabTabindex(tabs, activeIndex = -1) {
  const list = Array.isArray(tabs) ? tabs : [];
  const total = list.length;
  const target = total === 0 ? -1
    : (Number.isFinite(activeIndex) && activeIndex >= 0 && activeIndex < total
        ? Math.trunc(activeIndex) : 0);
  list.forEach((tab, index) => {
    if (tab && typeof tab === 'object') tab.tabIndex = sheetTabTabIndex(index === target);
  });
  return target;
}

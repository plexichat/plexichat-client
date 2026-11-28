/**
 * Single tab stop for the re-rendered member roster (UX-145).
 *
 * createMemberItem() used to assign tabIndex = 0 to every row, while the
 * windowed BoundedList only re-derives tab stops for role="option" rows. A
 * re-render, window swap or selection change therefore left one Tab stop per
 * mounted member (or a stale stop). Deriving the attribute from an explicit
 * active flag on both the render and selection paths keeps exactly one.
 *
 * Writes the `tabIndex` property only, so plain object stubs work and the
 * behaviour is assertable with scalar/attribute checks alone.
 */

/** tabIndex for one member row from its active flag. */
export function memberItemTabIndex(isActive) {
    return isActive === true ? 0 : -1;
}

/**
 * Write tabIndex on every row from the active index. A stale/out-of-range
 * index clamps to the first row so a re-render can never leave zero stops.
 *
 * @param {Array<{tabIndex?: number}>} rows plain stubs or DOM rows
 * @param {number} activeIndex index in the supplied array
 * @returns {number} index that received 0, or -1 for an empty list
 */
export function setMemberListTabStops(rows, activeIndex = 0) {
    const list = Array.isArray(rows) ? rows : [];
    if (list.length === 0) return -1;
    let target = Number(activeIndex);
    if (!Number.isFinite(target)) target = 0;
    target = Math.max(0, Math.min(Math.trunc(target), list.length - 1));
    list.forEach((row, index) => {
        if (row && typeof row === 'object') {
            row.tabIndex = memberItemTabIndex(index === target);
        }
    });
    return target;
}

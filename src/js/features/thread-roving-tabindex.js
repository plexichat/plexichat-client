/**
 * Single tab stop for the windowed thread list (UX-148).
 *
 * renderThreadsList() built every .thread-row with tabindex="0" through
 * BoundedList, which only re-derives stops for role="option" rows, so a
 * thread list of N mounted rows produced N document Tab stops. openThread()
 * then moved the active thread id without re-deriving the stop, leaving the
 * stop on a stale row (or on none after a window swap). Deriving tabIndex
 * from the active flag on both the render and selection paths keeps exactly
 * one row in the Tab order.
 *
 * Pure scalar helpers: they write only the tabIndex property, so plain object
 * stubs work and the behaviour is assertable with scalar/attribute checks
 * alone (no happy-dom DOM deep-diff).
 */

/** tabIndex for one thread row from its active flag. */
export function threadItemTabIndex(isActive) {
    return isActive === true ? 0 : -1;
}

/**
 * Index of the group's sole tab stop. The active thread wins; an off-screen or
 * unknown id falls back to the first row so a re-render never leaves zero.
 * @param {Array<{dataset?:{threadId?:string}}>} rows plain stubs or DOM rows
 * @param {string|number} activeThreadId id of the active thread
 * @returns {number} index that receives tabIndex 0 (-1 when empty)
 */
export function threadTabStop(rows, activeThreadId) {
    const list = Array.isArray(rows) ? rows : [];
    if (list.length === 0) return -1;
    const at = list.findIndex((row) => row && String(row.dataset?.threadId)
        === String(activeThreadId));
    return at >= 0 ? at : 0;
}

/**
 * Write tabIndex on every row so exactly one survives a render/window swap or
 * a selection change.
 * @param {Array<{dataset?:{threadId?:string},tabIndex?:number}>} rows
 * @param {string|number} activeThreadId id of the active thread
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function setThreadListTabStops(rows, activeThreadId) {
    const list = Array.isArray(rows) ? rows : [];
    const target = threadTabStop(list, activeThreadId);
    list.forEach((row, index) => {
        if (row && typeof row === 'object') {
            row.tabIndex = threadItemTabIndex(index === target);
        }
    });
    return target;
}

/**
 * Keyboard operability for the PlexiSum fill handle.
 *
 * The fill handle used to be a role="button" <div> with tabindex="-1" and a
 * single `mousedown` drag handler: no tab stop, no key handler, and no keyboard
 * fill command anywhere in the grid keydown handler. Keyboard and screen-reader
 * users could not fill a series at all. These pure helpers give the handle a
 * real tab stop, button semantics with a discoverable hint, and a keyboard
 * target that feeds the same `applyFill` state writer the pointer path ends in.
 * No DOM deep-diff required.
 */

/**
 * Keys that activate a button-style control from the keyboard. Enter and Space
 * match native <button> semantics; "Spacebar" is the legacy key value.
 * @param {string} [key]
 * @returns {boolean}
 */
export function fillKeyActivates(key) {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

/**
 * Target for the keyboard "fill down" gesture: the row immediately below the
 * selection, in the source range's last column so applyFill's down branch is
 * selected. Defensive for missing/invalid sources.
 *
 * @param {{r1?: number, c1?: number}} [source] Fill source built from selection.
 * @returns {{row: number, column: number}|null} Target cell, or null when invalid.
 */
export function fillTargetBelow(source) {
  if (!source) return null;
  const r1 = Number(source.r1);
  const c1 = Number(source.c1);
  if (!Number.isInteger(r1) || !Number.isInteger(c1) || r1 < 0 || c1 < 0) return null;
  return { row: r1 + 1, column: c1 };
}

/**
 * Apply focusable-button affordances to the fill handle. Idempotent and
 * mockable: an attribute is only written when the element does not already
 * define it. Returns the attribute map applied.
 *
 * @param {{setAttribute?: Function, hasAttribute?: Function}} [handle]
 * @param {{label?: string}} [options]
 */
export function labelFillHandle(handle, options = {}) {
  const { label = 'Fill series' } = options;
  const attrs = {
    role: 'button',
    tabindex: '0',
    'aria-label': `${label}. Press Enter or Space to fill down one row.`,
    title: `${label} — drag or press Enter / Space to fill down`,
  };
  if (handle && typeof handle.setAttribute === 'function') {
    Object.keys(attrs).forEach((attr) => {
      if (typeof handle.hasAttribute !== 'function' || !handle.hasAttribute(attr)) {
        handle.setAttribute(attr, attrs[attr]);
      }
    });
  }
  return attrs;
}

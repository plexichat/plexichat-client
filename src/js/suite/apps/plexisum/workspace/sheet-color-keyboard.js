/**
 * Keyboard operability for the PlexiSum sheet colour dot.
 *
 * Every sheet tab rendered a colour dot with role="button" whose only handler
 * was `click`: the dot had no tab stop and no key handler, so a keyboard or
 * screen-reader user could not change a sheet colour at all (neither the
 * sheet-actions menu nor the sheet context menu exposes the action). These
 * pure helpers give the dot a tab stop, button semantics with a discoverable
 * hint, and a key path that drives the exact same `cycleSheetColor` state
 * writer the pointer path uses. No DOM deep-diff required.
 */

/**
 * Keys that activate a button-style control from the keyboard. Enter and Space
 * match native <button> semantics; "Spacebar" is the legacy key value.
 * @param {string} [key]
 * @returns {boolean}
 */
export function sheetColorKeyActivates(key) {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

/**
 * Next palette index after one colour cycle. This is the identical wrap-around
 * math used by `cycleSheetColor`: an unset/non-integer index starts at 0 and
 * the last index wraps to 0. Defensive for missing/invalid palette sizes.
 *
 * @param {number} [current] Current colour index (or undefined/null when unset).
 * @param {number} [count] Number of colours in the palette.
 * @returns {number} The next index in [0, count-1] (0 when count is invalid).
 */
export function nextSheetColorIndex(current, count) {
  const total = Number(count);
  if (!Number.isFinite(total) || total <= 0) return 0;
  const base = Number.isInteger(current) && current >= 0 ? current + 1 : 0;
  return base % total;
}

/**
 * Apply focusable-button affordances to a colour dot. Idempotent and mockable:
 * an attribute is only written when the element does not already define it.
 * Returns the attribute map applied.
 *
 * @param {{setAttribute?: Function, hasAttribute?: Function}} [dot]
 * @param {{label?: string, index?: number, count?: number}} [options]
 */
export function labelSheetColorDot(dot, options = {}) {
  const { label = 'Change sheet colour', index = -1, count = 0 } = options;
  const known = Number.isInteger(index) && index >= 0 && Number(count) > 0;
  const name = known
    ? `${label}, colour ${index + 1} of ${count}. Press Enter or Space to change.`
    : `${label}. Press Enter or Space to change.`;
  const attrs = {
    role: 'button',
    tabindex: '0',
    'aria-label': name,
    title: `${label} — click or press Enter / Space`,
  };
  if (dot && typeof dot.setAttribute === 'function') {
    Object.keys(attrs).forEach((attr) => {
      if (typeof dot.hasAttribute !== 'function' || !dot.hasAttribute(attr)) {
        dot.setAttribute(attr, attrs[attr]);
      }
    });
  }
  return attrs;
}

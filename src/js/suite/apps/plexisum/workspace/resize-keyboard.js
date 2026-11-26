/**
 * Keyboard operability for PlexiSum's column/row resize grips.
 *
 * A grip used to be pointer-only (mousedown -> document mousemove/mouseup):
 * it carried role="separator" but no tab stop, no value attributes and no key
 * handler, so a keyboard or screen-reader user could not resize a column or
 * row at all. This module gives a grip Arrow-key resizing plus Home/End bounds
 * that mutates the exact same size state as the drag path (the caller routes
 * both through its shared size writer). Helpers are pure/mockable so the
 * regression can be asserted with scalars, no happy-dom DOM diff.
 */

/** Pixels a single arrow-key press changes a column width / row height. */
export const RESIZE_KEY_STEP = 8;

/**
 * Compute the next column width or row height for a resize-grip keypress.
 *
 * ArrowRight/ArrowDown grow, ArrowLeft/ArrowUp shrink by one step (clamped to
 * min/max), Home/End jump to the bounds. Unrelated keys return null so the
 * caller leaves them to other handlers (e.g. the enclosing header button).
 *
 * @param {string} [key] The pressed `event.key`.
 * @param {number} [current] Current size in pixels.
 * @param {number} [min] Lower bound in pixels.
 * @param {number} [max] Upper bound in pixels.
 * @param {number} [step] Step in pixels.
 * @returns {number|null} New size, or null when the key is unhandled.
 */
export function resizeSizeFromKey(key, current, min, max, step = RESIZE_KEY_STEP) {
  const base = Number(current) || 0;
  const lo = Number(min) || 0;
  const parsedMax = Number(max);
  const hi = Number.isFinite(parsedMax) ? parsedMax : lo;
  const parsedStep = Number(step);
  const named = Number.isFinite(parsedStep) && parsedStep > 0 ? parsedStep : RESIZE_KEY_STEP;
  let next = null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown': next = base + named; break;
    case 'ArrowLeft':
    case 'ArrowUp': next = base - named; break;
    case 'Home': next = lo; break;
    case 'End': next = hi; break;
    default: return null;
  }
  return Math.max(lo, Math.min(Math.max(lo, hi), Math.round(next)));
}

/**
 * Apply the focusable-separator affordances (a tab stop, value semantics and
 * a discoverability hint) to a resize grip. Idempotent and mockable: an
 * attribute is only written when the element does not already define it.
 * Returns the attribute map that was applied.
 *
 * @param {{setAttribute?: Function, hasAttribute?: Function}} [grip]
 * @param {{min?: number, max?: number, value?: number, label?: string, orientation?: string}} [options]
 */
export function labelResizeGrip(grip, options = {}) {
  const { min = 0, max = 0, value = 0, label = 'Resize', orientation } = options;
  const attrs = {
    tabindex: '0',
    'aria-valuemin': String(min),
    'aria-valuemax': String(max),
    'aria-valuenow': String(value),
    ...(orientation ? { 'aria-orientation': orientation } : {}),
    title: `${label} — drag or use arrow keys`,
  };
  if (grip && typeof grip.setAttribute === 'function') {
    Object.keys(attrs).forEach((name) => {
      if (typeof grip.hasAttribute !== 'function' || !grip.hasAttribute(name)) {
        grip.setAttribute(name, attrs[name]);
      }
    });
  }
  return attrs;
}

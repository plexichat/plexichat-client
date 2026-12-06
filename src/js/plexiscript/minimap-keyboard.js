/**
 * Keyboard operability for the PlexiScript minimap viewport navigator.
 *
 * The minimap <div> used to be pointer/wheel-only (mousedown + document
 * mousemove/mouseup, plus a wheel handler): a keyboard or screen-reader user
 * had no way to scroll the document from it. This module gives the minimap a
 * single tab stop, an accessible name, and arrow-key scrolling that mutates
 * the very same `scrollDOM.scrollTop` the pointer path writes. The geometry
 * helpers are pure so they can be checked with scalar assertions (no DOM diff).
 */

/** Document pixels the minimap scrolls per arrow-key press. */
export const MINIMAP_KEY_STEP = 40;

/**
 * Compute the next editor scrollTop for a minimap keypress.
 *
 * Arrow keys move one step toward the pressed direction (matching the wheel
 * handler, where a downward gesture increases scrollTop); PageUp/PageDown move
 * five steps; Home/End jump to the top/bottom of the scrollable range. The
 * result is clamped to [0, maxScrollTop] so the keyboard path can never push
 * scrollTop outside the range the pointer path already respects. Unrelated
 * keys return null so the caller leaves them to other handlers.
 *
 * @param {number} [scrollTop] Current editor scrollTop.
 * @param {string} [key] The pressed `event.key`.
 * @param {number} [maxScrollTop] Largest valid scrollTop (scrollHeight - clientHeight).
 * @returns {number|null} New scrollTop, or null when the key is unhandled.
 */
export function minimapScrollFromKey(scrollTop, key, maxScrollTop = Infinity) {
  const current = Number(scrollTop) || 0;
  const limit = Number(maxScrollTop);
  const max = Number.isFinite(limit) ? Math.max(0, limit) : Infinity;
  const clamp = (value) => Math.max(0, Math.min(max, value));
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight': return clamp(current + MINIMAP_KEY_STEP);
    case 'ArrowUp':
    case 'ArrowLeft': return clamp(current - MINIMAP_KEY_STEP);
    case 'PageDown': return clamp(current + MINIMAP_KEY_STEP * 5);
    case 'PageUp': return clamp(current - MINIMAP_KEY_STEP * 5);
    case 'Home': return 0;
    case 'End': return max;
    default: return null;
  }
}

/**
 * Apply the keyboard affordances (a tab stop plus an accessible name) to the
 * minimap element. Idempotent and mockable: an attribute is only written when
 * the element does not already define it. Returns the attribute map applied.
 *
 * @param {{setAttribute?: Function, hasAttribute?: Function}} [mini]
 * @returns {{tabindex: string, 'aria-label': string}}
 */
export function labelMinimap(mini) {
  const attrs = {
    tabindex: '0',
    'aria-label': 'PlexiScript minimap. Use arrow keys to scroll the document, Home and End to jump.',
  };
  if (mini && typeof mini.setAttribute === 'function') {
    Object.keys(attrs).forEach((name) => {
      if (typeof mini.hasAttribute !== 'function' || !mini.hasAttribute(name)) {
        mini.setAttribute(name, attrs[name]);
      }
    });
  }
  return attrs;
}

/**
 * Keyboard operability for the whiteboard minimap viewport navigator.
 *
 * The minimap <canvas> used to be pointer-only (pointerdown / pointermove /
 * pointerup): a keyboard or screen-reader user had no way to pan the board from
 * it at all. This module gives the canvas a single tab stop, an accessible
 * name and arrow-key panning that mutates the very same live view object as
 * the pointer path, plus Home to recenter. The geometry helpers are pure so
 * they can be checked with scalar assertions -- no happy-dom DOM diff.
 */

/** Board pixels the minimap pans the board per arrow-key press. */
export const MINIMAP_KEY_STEP = 40;

/**
 * Compute the next view pan for a minimap keypress.
 *
 * Arrow keys pan one step toward the pressed direction. The board moves
 * opposite the pan, matching the pointer path's
 * `panX = -(worldX - viewportWidth / 2) * zoom`: ArrowRight / ArrowDown
 * therefore decrease the corresponding pan (revealing content to the right or
 * below) and ArrowLeft / ArrowUp increase it. Home recenters to (0, 0).
 * Unrelated keys return null so the caller leaves them to other handlers.
 *
 * @param {{panX?: number, panY?: number}} [pan] Current view pan.
 * @param {string} [key] The pressed `event.key`.
 * @param {number} [step] Pan step in board pixels.
 * @returns {{panX: number, panY: number}|null} New pan, or null when unhandled.
 */
export function minimapPanFromKey(pan, key, step = MINIMAP_KEY_STEP) {
  const named = typeof step === 'number' && Number.isFinite(step) ? Math.max(0, step) : MINIMAP_KEY_STEP;
  const x = Number(pan && pan.panX) || 0;
  const y = Number(pan && pan.panY) || 0;
  switch (key) {
    case 'ArrowLeft': return { panX: x + named, panY: y };
    case 'ArrowRight': return { panX: x - named, panY: y };
    case 'ArrowUp': return { panX: x, panY: y + named };
    case 'ArrowDown': return { panX: x, panY: y - named };
    case 'Home': return { panX: 0, panY: 0 };
    default: return null;
  }
}

/**
 * Apply the keyboard affordances (a tab stop plus an accessible name) to the
 * minimap canvas. Idempotent and mockable: an attribute is only written when
 * the element does not already define it. Returns the attribute map applied.
 *
 * @param {{setAttribute?: Function, hasAttribute?: Function}} [mini]
 * @returns {{tabindex: string, 'aria-label': string}}
 */
export function labelMinimap(mini) {
  const attrs = {
    tabindex: '0',
    'aria-label': 'Whiteboard minimap. Use arrow keys to pan the board, Home to recenter.',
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

/**
 * aria-pressed sync for the whiteboard minimap toggle button.
 *
 * Minimap visibility was mirrored only into the visual `.active` class, so
 * assistive technology saw a static button with no pressed state and never
 * announced the toggle. This DOM-only helper keeps `aria-pressed` in lockstep
 * with the visual state and is scalar/testable without a layout engine.
 */

/**
 * Apply a minimap toggle's pressed state.
 *
 * @param {{setAttribute?: Function}} [button] Toggle element (mockable).
 * @param {boolean} visible Whether the minimap is shown.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setMinimapPressed(button, visible) {
  const pressed = visible ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-pressed', pressed);
  }
  return pressed;
}

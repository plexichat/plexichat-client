/**
 * aria-pressed sync for the PlexiScribe Format Painter toggle button.
 *
 * The painter's armed state was mirrored only into the visual `.active`
 * class, so assistive technology announced a static button and never saw
 * the state move when the painter was armed or cleared. This DOM-only
 * helper keeps `aria-pressed` in lockstep with the visual state and is
 * scalar/testable without a layout engine.
 */

/**
 * Apply a Format Painter button's pressed state.
 *
 * @param {{setAttribute?: Function}} [button] Toggle element (mockable).
 * @param {boolean} active Whether the painter is armed.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setPainterPressed(button, active) {
  const pressed = active ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-pressed', pressed);
  }
  return pressed;
}

/**
 * aria-pressed sync for the whiteboard tool-picker buttons.
 *
 * The selected tool was mirrored only into the visual `.active` class, so
 * assistive technology announced each tool as an unpressed static button and
 * never saw the selection move. This DOM-only helper keeps `aria-pressed` in
 * lockstep with the visual state and is scalar/testable without a layout
 * engine.
 */

/**
 * Apply a tool button's pressed state.
 *
 * @param {{setAttribute?: Function}} [button] Tool element (mockable).
 * @param {boolean} active Whether the tool is selected.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setToolPressed(button, active) {
  const pressed = active ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-pressed', pressed);
  }
  return pressed;
}

/**
 * aria-pressed sync for the "Set as startup conversation" toggle button.
 *
 * The button's on/off state was mirrored only into the visual .active class
 * (plus a title string), so assistive technology announced a static button
 * and never saw the state move when a DM was pinned or unpinned as the
 * startup conversation. This DOM-only helper keeps aria-pressed in lockstep
 * with the visual state and is scalar/testable without a layout engine.
 */

/**
 * Apply a startup-conversation toggle's pressed state.
 *
 * @param {{setAttribute?: Function}} [button] Toggle element (mockable).
 * @param {boolean} active Whether this conversation is the startup default.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setStartupPressed(button, active) {
  const pressed = active ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-pressed', pressed);
  }
  return pressed;
}

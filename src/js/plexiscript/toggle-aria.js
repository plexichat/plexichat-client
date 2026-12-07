/**
 * aria-pressed sync for PlexiScript editor toolbar toggle buttons.
 *
 * The Line Numbers / Word Wrap / Minimap toolbar buttons used to carry their
 * on/off state only in the visual `.active` class. Assistive technology
 * announced them as static buttons, and the announced state went stale on
 * every toggle -- including minimap toggles driven from minimap.js -- even
 * though the button looked pressed. This DOM-only helper keeps `aria-pressed`
 * in lockstep with the visual state and is scalar/testable without a layout
 * engine.
 */

/**
 * Apply a toggle button's pressed state.
 *
 * @param {{setAttribute?: Function}} [button] Toggle element (mockable).
 * @param {boolean} active Whether the toggle is on.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setTogglePressed(button, active) {
  const pressed = active ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-pressed', pressed);
  }
  return pressed;
}

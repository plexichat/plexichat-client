/**
 * aria-expanded/aria-controls sync for the PlexiScript terminal disclosure.
 *
 * The "Toggle terminal" button reveals a custom region (not a native
 * <details>). Its open/closed state used to live only in the region's `.hidden`
 * class, so assistive technology announced a static button with no way to
 * tell whether the panel was showing. This DOM-only helper paints the trigger
 * state from the same paint path that paints the region, and stays scalar /
 * attribute-testable without a layout engine.
 */

/**
 * Apply a disclosure trigger's expanded state.
 *
 * @param {{setAttribute?: Function}} [button] Trigger element (mockable).
 * @param {boolean} expanded Whether the controlled region is visible.
 * @param {string} [controlsId] id of the region the trigger controls.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setTerminalExpanded(button, expanded, controlsId) {
  const value = expanded ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-expanded', value);
    if (typeof controlsId === 'string' && controlsId) {
      button.setAttribute('aria-controls', controlsId);
    }
  }
  return value;
}

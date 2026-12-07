/**
 * aria-expanded/aria-controls sync for the PlexiScript find/replace disclosure.
 *
 * The toolbar's Find and Replace buttons reveal the custom find bar (not a
 * native <details>). Their state used to live only in the bar's `.hidden`
 * class, so assistive technology announced two static buttons with no way to
 * tell whether the bar was showing. Their sibling terminal toggle already
 * paints aria-expanded/aria-controls from one shared path; these buttons do
 * the same. DOM-only and plain-object safe, so the contract stays testable
 * without a layout engine.
 */

/**
 * Apply a find/replace trigger's expanded state.
 *
 * @param {{setAttribute?: Function}} [button] Trigger element (mockable).
 * @param {boolean} expanded Whether the controlled find bar is visible.
 * @param {string} [controlsId] id of the find bar the trigger controls.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setFindReplaceExpanded(button, expanded, controlsId) {
  var value = expanded ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-expanded', value);
    if (typeof controlsId === 'string' && controlsId) {
      button.setAttribute('aria-controls', controlsId);
    }
  }
  return value;
}

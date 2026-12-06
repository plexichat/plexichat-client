/**
 * Reply-composer disclosure sync for the PlexiScribe comments list.
 *
 * renderComments() rebuilds every thread row from state. The Reply trigger used
 * to be painted with a hardcoded aria-expanded="false" and a hidden composer,
 * so a composer the user had left open silently reverted to collapsed on the
 * next list re-render (filter change, resolve, add or reply) while the tracked
 * open-thread state still said open. Paint the trigger and the region from one
 * value so every render path agrees. Scalar/attribute-only, so it is testable
 * without a layout engine.
 */

/**
 * Apply a reply composer's disclosure state.
 *
 * @param {{setAttribute?: Function}} [button] Reply trigger (mockable).
 * @param {{classList?: object}} [composer] Composer region (mockable).
 * @param {boolean} expanded Whether the composer should be visible.
 * @param {string} [controlsId] id of the composer region the trigger controls.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setReplyExpanded(button, composer, expanded, controlsId) {
  const value = expanded ? 'true' : 'false';
  if (button && typeof button.setAttribute === 'function') {
    button.setAttribute('aria-expanded', value);
    if (typeof controlsId === 'string' && controlsId) {
      button.setAttribute('aria-controls', controlsId);
    }
  }
  if (composer && composer.classList && typeof composer.classList.toggle === 'function') {
    composer.classList.toggle('hidden', !expanded);
  }
  return value;
}

/**
 * A11y (WCAG 4.1.3 Status Messages): the friend-invite button swaps its label
 * from "Invite" to "Sent!" after the request resolves. That confirmation was
 * visual-only, so screen-reader users never heard the result. Marking the
 * confirmation node itself as a polite, atomic live region makes assistive
 * tech announce "Sent!" when the text changes.
 *
 * Only setAttribute is used, so this is testable with a minimal plain node
 * stub (no happy-dom, no DOM deep-diff).
 */

/** Apply polite atomic live semantics to an inline confirmation node. */
export function markInviteConfirmationLive(node) {
  if (!node || typeof node.setAttribute !== 'function') return false;
  node.setAttribute('aria-live', 'polite');
  node.setAttribute('aria-atomic', 'true');
  return true;
}

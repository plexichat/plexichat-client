/**
 * Accessible status announcements for friend-request actions.
 *
 * Async friend actions (send/accept/decline/block/...) used to report their
 * outcome only through a visual toast. Screen-reader users had no dedicated
 * status message from the action itself: a sighted user saw "Friend request
 * sent!" while assistive tech was left with no result announcement. This
 * module owns one shared, polite status node and a single paint path that
 * keeps its text, role and live semantics in sync on every update. The scalar
 * helpers are dependency- and DOM-free so they are unit-testable under bare
 * Node.
 */

const STATUS_NODE_ID = 'friend-action-status';

/** Coerce an action result message to a plain string (empty when absent). */
export function friendActionStatusMessage(message) {
  return message === null || message === undefined ? '' : String(message);
}

/**
 * Paint the retained status node: write the message and keep the role/live
 * semantics in sync on every update. Identical consecutive results toggle a
 * zero-width space so a live region re-announces without cloning the node.
 * @returns {boolean} false when no node was supplied
 */
export function syncFriendActionStatus(node, message) {
  if (!node) return false;
  const text = friendActionStatusMessage(message);
  node.textContent = node.textContent === text ? `${text}\u200b` : text;
  if (typeof node.setAttribute === 'function') {
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
  }
  return true;
}

/**
 * Return the one shared, screen-reader-only status node, creating it on first
 * use. Returns null when no document is available (e.g. bare-Node unit tests).
 */
export function getFriendActionStatusNode(doc) {
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (!d || typeof d.getElementById !== 'function') return null;
  let node = d.getElementById(STATUS_NODE_ID);
  if (!node) {
    node = d.createElement('div');
    node.id = STATUS_NODE_ID;
    node.className = 'pcx-sr-only';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    d.body.appendChild(node);
  }
  return node;
}

/** Announce an action result through the shared status node. */
export function announceFriendActionResult(message) {
  return syncFriendActionStatus(getFriendActionStatusNode(), message);
}

export default {
  friendActionStatusMessage,
  syncFriendActionStatus,
  getFriendActionStatusNode,
  announceFriendActionResult,
};

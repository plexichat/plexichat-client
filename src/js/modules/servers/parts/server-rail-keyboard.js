/**
 * Keyboard operability for the chat server rail (guild selector) rows.
 *
 * Every server rail row was a clickable <div> whose only handler was `click`
 * (plus `contextmenu`): it had no tab stop, no button role and no key handler.
 * A keyboard or screen-reader user therefore could not switch servers at all.
 * These pure helpers give each row a tab stop, button semantics with a
 * discoverable hint, an activation predicate shared with the pointer path's
 * state writer, and focus restoration after the rail is re-rendered. No DOM
 * deep-diff required.
 */

/**
 * Keys that activate a button-style rail row. Enter and Space match native
 * <button> semantics; "Spacebar" is the legacy key value.
 * @param {string} [key]
 * @returns {boolean}
 */
export function serverRailKeyActivates(key) {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

/**
 * Apply focusable-button affordances to a server rail row. Idempotent: an
 * attribute is only written when the element does not already define it, so a
 * reconciled re-render never stomps a name a caller already supplied.
 * Returns the attribute map applied.
 *
 * @param {{setAttribute?: Function, hasAttribute?: Function}} [item]
 * @param {{label?: string}} [options]
 */
export function labelServerRailItem(item, options = {}) {
  const { label = 'Select server' } = options;
  const attrs = {
    role: 'button',
    tabindex: '0',
    'aria-label': label,
    title: `${label} — click or press Enter / Space`,
  };
  if (item && typeof item.setAttribute === 'function') {
    Object.keys(attrs).forEach((attr) => {
      if (typeof item.hasAttribute !== 'function' || !item.hasAttribute(attr)) {
        item.setAttribute(attr, attrs[attr]);
      }
    });
  }
  return attrs;
}

/**
 * Refocus the server rail row after an activation re-renders the list. Kept
 * DOM-light so it is testable with plain object stubs. Returns the focused
 * element, or null when it cannot be found or focused.
 *
 * @param {{querySelector?: Function}} [doc]
 * @param {string|number} [serverId]
 * @returns {*} the focused element or null
 */
/**
 * Stable focus target for the server rail. The rail container is a labelled
 * region that already carries a tab stop (see app.html), so it is safe to
 * receive programmatic focus when the activated row disappears.
 */
const SERVER_RAIL_FALLBACK_SELECTOR = '#server-list';

/**
 * Refocus the server rail row after an activation re-renders the list. Kept
 * DOM-light so it is testable with plain object stubs. Returns the focused
 * element, or null when neither the row nor a live stable container exists.
 *
 * @param {{querySelector?: Function}} [doc]
 * @param {string|number} [serverId]
 * @param {string} [fallbackSelector]
 * @returns {*} the focused element or null
 */
export function restoreServerRailFocus(doc, serverId, fallbackSelector = SERVER_RAIL_FALLBACK_SELECTOR) {
  if (!doc || typeof doc.querySelector !== 'function' || serverId == null || serverId === '') return null;
  const selector = `[data-server-id="${String(serverId).replace(/["\\]/g, '')}"]`;
  const item = doc.querySelector(selector);
  if (item && item.isConnected !== false && typeof item.focus === 'function') {
    item.focus({ preventScroll: true });
    return item;
  }
  // Deterministic fallback: the activation can remove the very row it came
  // from. Hand focus to the rail container instead of leaving it on a
  // detached node / <body>, and make the container focusable if needed.
  if (!fallbackSelector) return null;
  const container = doc.querySelector(fallbackSelector);
  if (!container || container.isConnected === false || typeof container.focus !== 'function') return null;
  if (typeof container.hasAttribute === 'function' && typeof container.setAttribute === 'function' &&
      !container.hasAttribute('tabindex')) {
    container.setAttribute('tabindex', '-1');
  }
  container.focus({ preventScroll: true });
  return container;
}

/**
 * Remember which server rail row owns focus before a reconcile. Reordering a
 * node with insertBefore (or removing it) detaches it, and the browser moves
 * focus to <body>; the rail renderer needs the id to put focus back.
 * Kept DOM-light so it is testable with plain object stubs.
 *
 * @param {{activeElement?: *}} [doc]
 * @returns {string|null} server id, or null when focus is not inside a rail row
 */
export function captureServerRailFocus(doc) {
  const active = doc?.activeElement;
  if (!active || typeof active.closest !== 'function') return null;
  const item = active.closest('.server-item[data-server-id]');
  if (!item || typeof item.getAttribute !== 'function') return null;
  const id = item.getAttribute('data-server-id');
  return id == null || id === '' ? null : String(id);
}

/**
 * Put focus back after a rail reconcile that moved or removed the focused
 * row. No-op while focus is still on a live element, so a background
 * re-render can never steal focus from the composer or a dialog.
 *
 * @param {{activeElement?: *, body?: *, documentElement?: *, querySelector?: Function}} [doc]
 * @param {string|null} [serverId] value returned by captureServerRailFocus
 * @returns {*} the focused element or null
 */
export function restoreServerRailFocusAfterRender(doc, serverId) {
  if (!doc || serverId == null || serverId === '') return null;
  const active = doc.activeElement;
  const focusStillLive = active != null && active !== doc.body && active !== doc.documentElement
    && active.isConnected !== false;
  if (focusStillLive) return null;
  return restoreServerRailFocus(doc, serverId);
}

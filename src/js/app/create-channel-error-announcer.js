/**
 * Assertive announcement for shell-form errors that are not tied to a single
 * control (for example the channel-create "No server selected" failure).
 *
 * That copy used to be written straight into the plain #create-channel-error
 * div, so screen readers were never told the async submit failed -- unlike the
 * sibling validation paths that go through flagFieldError (role=alert,
 * aria-live=assertive). This region is announcement-only: it never flags a
 * control with aria-invalid and never adds an aria-describedby link.
 *
 * A live region is only observed when it is already in the accessibility tree
 * before its text changes. Creating the aria-live node inside the error path
 * set role/aria-live and the message in the same tick, so assistive tech saw
 * nothing. The region is now created once, up front, by
 * initCreateChannelAnnouncer() during composer setup; announce/clear only ever
 * write text to that pre-existing region.
 */

const ANNOUNCER_ID = 'create-channel-error-announcer';

/**
 * Create and mount the persistent assertive live region once, before any
 * announcement is needed, and return it. An already-mounted region is reused
 * (never re-created) and its semantics are repaired here, at setup time.
 */
export function initCreateChannelAnnouncer() {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return null;
  let node = doc.getElementById(ANNOUNCER_ID);
  if (!node) {
    if (typeof doc.createElement !== 'function') return null;
    node = doc.createElement('div');
    node.id = ANNOUNCER_ID;
    node.className = 'pcx-sr-only';
    node.textContent = '';
    const visible = doc.getElementById('create-channel-error');
    if (visible && visible.parentNode) visible.parentNode.appendChild(node);
    else if (doc.body && typeof doc.body.appendChild === 'function') doc.body.appendChild(node);
    else return null;
  }
  node.setAttribute('role', 'alert');
  node.setAttribute('aria-live', 'assertive');
  node.setAttribute('aria-atomic', 'true');
  return node;
}

/** Look up the region created at setup; never creates one on demand. */
export function getCreateChannelAnnouncer() {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return null;
  return doc.getElementById(ANNOUNCER_ID) || null;
}

/** Populate the already-mounted assertive announcer with a form-level failure. */
export function announceCreateChannelError(message) {
  const node = getCreateChannelAnnouncer();
  if (node) node.textContent = message || '';
}

/** Clear the announcer so a later success is not re-announced as a failure. */
export function clearCreateChannelAnnouncement() {
  const node = globalThis.document?.getElementById?.(ANNOUNCER_ID);
  if (node) node.textContent = '';
}

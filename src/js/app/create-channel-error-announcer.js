/**
 * Assertive announcement for shell-form errors that are not tied to a single
 * control (for example the channel-create "No server selected" failure).
 *
 * That copy used to be written straight into the plain #create-channel-error
 * div, so screen readers were never told the async submit failed -- unlike the
 * sibling validation paths that go through flagFieldError (role=alert,
 * aria-live=assertive). This region is announcement-only: it never flags a
 * control with aria-invalid and never adds an aria-describedby link.
 */

const ANNOUNCER_ID = 'create-channel-error-announcer';

/** Ensure the persistent assertive live region exists and return it. */
export function getCreateChannelAnnouncer() {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return null;
  let node = doc.getElementById(ANNOUNCER_ID);
  if (!node && typeof doc.createElement === 'function') {
    node = doc.createElement('div');
    node.id = ANNOUNCER_ID;
    node.className = 'pcx-sr-only';
    const visible = doc.getElementById('create-channel-error');
    if (visible && visible.parentNode) visible.parentNode.appendChild(node);
    else if (doc.body) doc.body.appendChild(node);
  }
  if (node) {
    node.setAttribute('role', 'alert');
    node.setAttribute('aria-live', 'assertive');
  }
  return node || null;
}

/** Populate the assertive announcer with a form-level failure message. */
export function announceCreateChannelError(message) {
  const node = getCreateChannelAnnouncer();
  if (node) node.textContent = message || '';
}

/** Clear the announcer so a later success is not re-announced as a failure. */
export function clearCreateChannelAnnouncement() {
  const node = globalThis.document?.getElementById?.(ANNOUNCER_ID);
  if (node) node.textContent = '';
}

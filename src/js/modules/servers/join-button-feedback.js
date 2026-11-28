/**
 * Shared recovery for the in-message "Join Server" buttons.
 *
 * A redeem can fail in two ways: PlexiAPI resolves with `{error}`
 * (invalid / expired / revoked / maxed invite), which joinServer() already
 * turns into an announced, actionable toast, or the request itself rejects
 * (offline / timeout / CORS), which used to leave the button pinned on
 * "Joining..." with no explanation at all. This helper owns the busy/idle
 * transitions for both paths and returns a scalar outcome, so the behaviour
 * is testable with plain stubs instead of a happy-dom DOM deep-diff.
 */

export const JOIN_BUTTON_LABELS = Object.freeze({
  idle: 'Join Server',
  busy: 'Joining...',
  joined: 'Joined!',
});

export const JOIN_NETWORK_ERROR_MESSAGE =
  'Could not reach the server. Check your connection and try again.';

/**
 * Run one redeem attempt against an injected button and join function.
 *
 * @param {{textContent: string, disabled: boolean}} button
 * @param {() => Promise<*>} join - the redeem request (window.joinServer)
 * @param {(message: string) => void} [reportError] - announced error sink
 * @returns {Promise<'joined'|'failed'|'network-error'>}
 */
export async function runJoinRequest(button, join, reportError) {
  // Immediate, visible busy state: a second click cannot start a duplicate
  // redeem while the first one is in flight.
  button.disabled = true;
  button.textContent = JOIN_BUTTON_LABELS.busy;
  // A disabled control with a busy label is silent to assistive tech.
  // Mirror the sibling in-message action handlers: expose the pending
  // redeem as busy on the live button until every path settles.
  button.setAttribute?.('aria-busy', 'true');

  try {
    const result = await join();
    if (result) {
      button.textContent = JOIN_BUTTON_LABELS.joined;
      return 'joined';
    }
    button.textContent = JOIN_BUTTON_LABELS.idle;
    button.disabled = false;
    return 'failed';
  } catch {
    // A rejected fetch never reaches joinServer()'s own error branch, so no
    // toast is produced there. Restore the control and hand the caller an
    // actionable message to announce.
    button.textContent = JOIN_BUTTON_LABELS.idle;
    button.disabled = false;
    if (typeof reportError === 'function') {
      reportError(JOIN_NETWORK_ERROR_MESSAGE);
    }
    return 'network-error';
  } finally {
    // Joined, refused and rejected requests all settle here: drop the
    // busy flag even when the joined state keeps the button disabled.
    button.removeAttribute?.('aria-busy');
  }
}

/**
 * Shared recovery for the in-message "Join Server" buttons.
 *
 * A redeem can fail in two ways: PlexiAPI resolves with `{error}`
 * (invalid / expired / revoked / maxed invite), which joinServer() already
 * turns into an announced, actionable toast, or the request itself fails
 * (offline / timeout / CORS), which used to leave the button pinned on
 * "Joining..." with no explanation at all. This helper owns the busy/idle
 * transitions for both paths and returns a scalar outcome, so the behaviour
 * is testable with plain stubs instead of a happy-dom DOM deep-diff.
 */

import {
  INVITE_ERROR_MESSAGES,
  isDefinitiveInviteRefusal,
  takeJoinError,
} from './invite-error.js';

export const JOIN_BUTTON_LABELS = Object.freeze({
  idle: 'Join Server',
  busy: 'Joining...',
  joined: 'Joined!',
  unavailable: 'Invite unavailable',
});

// One source of truth for the connectivity copy: the invite classifier
// reports the same reason for a request that never got a response.
export const JOIN_NETWORK_ERROR_MESSAGE = INVITE_ERROR_MESSAGES.network;

/**
 * Revive a submit button parked as "Invite unavailable" (see the
 * join-server modal in listeners-composer.js) once the user edits the
 * code away from the definitively refused one. The in-message buttons
 * from runJoinRequest carry an immutable code, so they stay terminal;
 * the modal's code field is editable, so a *different* code must make
 * the button retryable again while the same (trimmed) code must not.
 *
 * @param {{textContent: string, disabled: boolean}|null} button
 * @param {string|null} unavailableCode - the code that was refused
 * @param {string} currentCode - the field's current value
 * @returns {boolean} true when the button was restored to idle
 */
export function reviveJoinSubmitButton(button, unavailableCode, currentCode) {
  if (!button || !unavailableCode) return false;
  if (String(currentCode ?? '').trim() === String(unavailableCode).trim()) {
    return false;
  }
  button.disabled = false;
  button.textContent = JOIN_BUTTON_LABELS.idle;
  return true;
}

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
    // A definitive refusal (expired / revoked / exhausted invite) can
    // never succeed on retry: leave the button disabled with a terminal
    // label instead of restoring an inviting "Join Server" that only
    // re-spends a redeem attempt (and its guess-budget charge) per click.
    // joinServer() already toasted the specific reason; takeJoinError()
    // is the one-shot record of it. Unknown refusals restore the idle
    // button so a transient failure stays retryable.
    if (isDefinitiveInviteRefusal(takeJoinError())) {
      button.textContent = JOIN_BUTTON_LABELS.unavailable;
      return 'failed';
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

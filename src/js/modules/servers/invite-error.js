/**
 * Pure invite-feedback helpers shared by every invite surface (join modal,
 * invite-code deep link, server settings). No DOM and no globals: the
 * classification is a scalar function of the API error, so it can be unit
 * tested without a happy-dom DOM deep-diff.
 */

export const INVITE_ERROR_MESSAGES = Object.freeze({
    expired: 'This invite has expired. Ask the server owner for a new link.',
    max_uses: 'This invite has reached its maximum number of uses. Ask the server owner for a new link.',
    revoked: 'This invite has been revoked. Ask the server owner for a new link.',
    invalid: 'This invite code is invalid. Check the link and try again.',
    network: 'Could not reach the server. Check your connection and try again.',
});

// The request itself failed, so nothing is known about the invite. The API
// layer mints code 0 when no HTTP response ever arrived (fetch rejection,
// timeout, refused target); browsers word that rejection differently
// ("Failed to fetch", "Load failed", "NetworkError..."), so also match the
// transport wording when only a raw error object reaches the classifier.
const NO_RESPONSE_CODE = 0;
const NETWORK_FAILURE_MESSAGE =
    /failed to fetch|network ?error|load failed|timed? ?out|aborted|offline/i;

function isNetworkFailure(error, message) {
    const code = error.code;
    if (code === NO_RESPONSE_CODE || code === String(NO_RESPONSE_CODE)) return true;
    return NETWORK_FAILURE_MESSAGE.test(message);
}

/** Last failed join, consumed once by the join modal to show a specific reason. */
let lastJoinError = null;
export function setLastJoinError(error) {
    lastJoinError = error || null;
}
export function takeJoinError() {
    const error = lastJoinError;
    lastJoinError = null;
    return error;
}

/**
 * Clear the global join error only when it is still this exact object.
 * A consumer that already took its own code's per-code refusal uses
 * this to drop the matching global copy without stealing a different
 * code's refusal recorded in between.
 */
export function discardLastJoinError(error) {
    if (error && lastJoinError === error) {
        lastJoinError = null;
    }
}

/**
 * Classify an invite API error into one of five user-facing reasons.
 * Prefers an explicit machine-readable `code` / `reason` from the server and
 * falls back to the human message for older servers that only send text.
 * @param {{code?: string|number, reason?: string, message?: string}} error
 * @returns {'expired'|'max_uses'|'revoked'|'invalid'|'network'}
 */
export function classifyInviteError(error) {
    if (!error) return 'invalid';
    const code = String(error.code ?? '').toLowerCase();
    const reason = String(error.reason ?? '').toLowerCase();
    const message = String(error.message ?? '').toLowerCase();
    const explicit = `${code} ${reason}`;

    // No response means the invite's state is unknown: never blame the code
    // for a connectivity failure (offline, timeout, CORS).
    if (isNetworkFailure(error, message)) return 'network';

    if (Number(error.code) === 410 || explicit.includes('expired')) return 'expired';
    if (explicit.includes('max_uses') || explicit.includes('maxuses') || explicit.includes('fully_used')) {
        return 'max_uses';
    }
    if (explicit.includes('revoked')) return 'revoked';

    if (message.includes('expired')) return 'expired';
    if (message.includes('max uses') || message.includes('maximum')
        || message.includes('fully used')) return 'max_uses';
    if (message.includes('revoked')) return 'revoked';
    return 'invalid';
}

/**
 * True when a refusal means the invite itself is dead (expired, revoked or
 * at its use cap), so retrying the same code can never succeed. Unknown
 * refusals (invalid fallback, 403/409/429/5xx) and connectivity failures
 * are not definitive: the same button may legitimately be retried.
 * @param {{code?: string|number, reason?: string, message?: string}|null} error
 * @returns {boolean}
 */
export function isDefinitiveInviteRefusal(error) {
    const kind = classifyInviteError(error);
    return kind === 'expired' || kind === 'max_uses' || kind === 'revoked';
}

/** @returns {string} a distinct, actionable message for the classified error */
export function describeInviteError(error) {
    return INVITE_ERROR_MESSAGES[classifyInviteError(error)];
}

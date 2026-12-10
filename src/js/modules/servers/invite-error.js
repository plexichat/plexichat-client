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
});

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
 * Classify an invite API error into one of four user-facing reasons.
 * Prefers an explicit machine-readable `code` / `reason` from the server and
 * falls back to the human message for older servers that only send text.
 * @param {{code?: string|number, reason?: string, message?: string}} error
 * @returns {'expired'|'max_uses'|'revoked'|'invalid'}
 */
export function classifyInviteError(error) {
    if (!error) return 'invalid';
    const code = String(error.code ?? '').toLowerCase();
    const reason = String(error.reason ?? '').toLowerCase();
    const message = String(error.message ?? '').toLowerCase();
    const explicit = `${code} ${reason}`;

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

/** @returns {string} a distinct, actionable message for the classified error */
export function describeInviteError(error) {
    return INVITE_ERROR_MESSAGES[classifyInviteError(error)];
}

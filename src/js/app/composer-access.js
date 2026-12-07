/**
 * Pure model of the message composer's blocked states.
 *
 * The shell used to know exactly one blocked state -- a server timeout -- and
 * rendered it by disabling the textarea only. A channel where the account has
 * no `messages.send` permission still looked like a ready composer, so the
 * first feedback was a failed request, and a timed-out composer still let the
 * separate Send button submit the draft. This module owns the decision (which
 * state applies, whether the composer is disabled, what the user is told) so
 * the DOM layer stays a thin renderer and every state is unit-testable with
 * scalars.
 */

export const COMPOSER_ACCESS = Object.freeze({
    READY: 'ready',
    TIMEOUT: 'timeout',
    NO_PERMISSION: 'no_permission',
});

const DIRECT_CONVERSATION_TYPES = new Set(['dm', 'group_dm', 'notes']);

/**
 * True for a conversation where server permission bits do not apply.
 * A missing/unknown type counts as direct so an incomplete channel payload
 * can never lock the composer.
 *
 * @param {string|null|undefined} channelType
 * @returns {boolean}
 */
export function isDirectConversation(channelType) {
    return channelType == null || DIRECT_CONVERSATION_TYPES.has(String(channelType));
}

/**
 * Short duration label: "8s", "2m", "2m 5s".
 *
 * @param {number|string} totalSeconds
 * @returns {string}
 */
export function formatBlockDuration(totalSeconds) {
    const seconds = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return minutes > 0 ? `${minutes}m ${rest}s` : `${rest}s`;
}

/**
 * Decide the composer's access state from already-resolved facts.
 *
 * `permissionsKnown` is deliberately separate from `canSendMessages`:
 * hasPermission() returns false both for a real denial and for a server whose
 * permission map has not loaded yet. Locking the composer on "not loaded yet"
 * would be a regression, so unknown permissions fail open and the server stays
 * the final authority.
 *
 * @param {{
 *   hasChannel?: boolean,
 *   channelName?: string,
 *   isDM?: boolean,
 *   permissionsApply?: boolean,
 *   permissionsKnown?: boolean,
 *   canSendMessages?: boolean,
 *   timeoutUntilMs?: number|string|null,
 *   timeoutReason?: string|null,
 *   nowMs?: number,
 * }} [facts]
 * @returns {{
 *   kind: string,
 *   disabled: boolean,
 *   placeholder: string,
 *   remainingSeconds: number,
 *   noticeText: string|null,
 * }}
 */
export function resolveComposerAccess(facts = {}) {
    const nowMs = Number.isFinite(Number(facts.nowMs)) ? Number(facts.nowMs) : Date.now();

    if (facts.hasChannel !== true) {
        return {
            kind: COMPOSER_ACCESS.READY,
            disabled: false,
            placeholder: 'Select a channel',
            remainingSeconds: 0,
            noticeText: null,
        };
    }

    const channelName = typeof facts.channelName === 'string' ? facts.channelName : '';
    const placeholder = facts.isDM === true
        ? `Message ${channelName}`
        : `Message #${channelName}`;

    // A server timeout is per-server membership state. Direct conversations
    // (DMs, group DMs, notes) are not in a server, so a timeout earned
    // elsewhere must not lock their composer: the backend only enforces
    // timeouts on server-channel sends.
    const timeoutUntil = Number(facts.timeoutUntilMs);
    if (facts.isDM !== true
        && facts.timeoutUntilMs != null
        && Number.isFinite(timeoutUntil)
        && timeoutUntil > nowMs) {
        const remainingSeconds = Math.max(1, Math.ceil((timeoutUntil - nowMs) / 1000));
        const reason = typeof facts.timeoutReason === 'string' && facts.timeoutReason.trim()
            ? ` Reason: ${facts.timeoutReason.trim()}`
            : '';
        return {
            kind: COMPOSER_ACCESS.TIMEOUT,
            disabled: true,
            placeholder: `You are timed out for another ${formatBlockDuration(remainingSeconds)}`,
            remainingSeconds,
            noticeText: `You have been temporarily restricted from sending messages.${reason}`,
        };
    }

    if (facts.permissionsApply !== false
        && facts.permissionsKnown === true
        && facts.canSendMessages === false) {
        return {
            kind: COMPOSER_ACCESS.NO_PERMISSION,
            disabled: true,
            placeholder: 'You cannot send messages in this channel',
            remainingSeconds: 0,
            noticeText: 'You do not have permission to send messages in this channel. You can still read the conversation.',
        };
    }

    return {
        kind: COMPOSER_ACCESS.READY,
        disabled: false,
        placeholder,
        remainingSeconds: 0,
        noticeText: null,
    };
}

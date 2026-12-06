/** Resolve which invite the shared Invite modal's controls belong to. */

/**
 * The Invite modal is shared by server invites and channel invites, and its
 * Expires After / Max Uses controls regenerate the invite on change. The
 * invite created last records its scope in AppState; resolve that scope
 * before falling back to the active channel. Without this, a channel invite
 * opened after a server invite regenerated the stale server invite (and a
 * channel invite opened from another channel's context menu regenerated the
 * active channel's invite), silently replacing the link on screen.
 *
 * @param {{
 *   currentInviteServerId?: unknown,
 *   currentInviteChannelId?: unknown,
 *   currentChannel?: {id?: unknown},
 * }} [state]
 * @returns {{type: 'server'|'channel', id: unknown}|null}
 */
export function inviteRegenerationTarget(state) {
    if (!state) return null;
    if (state.currentInviteServerId) {
        return { type: 'server', id: state.currentInviteServerId };
    }
    if (state.currentInviteChannelId) {
        return { type: 'channel', id: state.currentInviteChannelId };
    }
    if (state.currentChannel?.id) {
        return { type: 'channel', id: state.currentChannel.id };
    }
    return null;
}

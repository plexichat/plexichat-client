/**
 * Message Reactions Module
 * Add/remove reactions, reaction toggling, and hover lists.
 * Extracted from message-ui.js
 */

import { retryWhenTransient } from '../../api/retry.js';
import { invalidateReactionAggregate } from './reaction-aggregate.js';

const MessageReactions = {
    /**
     * Add a reaction to a message with optimistic update.
     */
    async addReaction(messageId, emoji) {
        if (!AppState.currentChannel?.id) return;
        const channelId = AppState.currentChannel.id;
        const messages = AppState.messages[channelId] || [];
        const message = messages.find(m => String(m.id) === String(messageId));
        if (!message) return;

        // Optimistic update. Adding is idempotent: if the caller already owns
        // this emoji, the server PUT records nothing new, so bumping the local
        // count here would show a phantom +1 (the emoji picker and the
        // context-menu "Add Reaction" both call addReaction unconditionally).
        // There is nothing to reconcile, so skip the request and the repaint.
        message.reactions = message.reactions || [];
        const existingReaction = message.reactions.find(r => r.emoji === emoji);
        if (existingReaction && existingReaction.me) {
            return;
        }
        if (!existingReaction) {
            message.reactions.push({ emoji: emoji, count: 1, me: true });
        } else {
            existingReaction.count++;
            existingReaction.me = true;
        }
        // Invalidate before the repaint: messageSignature() now memoizes the
        // reaction aggregate, so an in-place count/me change must drop it.
        invalidateReactionAggregate(messageId);

        // Re-render
        this._renderReactions(channelId);

        // API call. A reaction PUT is idempotent, so a transient failure (a
        // dropped connection, a 503) gets one quiet retry before the optimistic
        // add is rolled back and the user is told it failed.
        const result = await retryWhenTransient(
            () => PlexiAPI.addReaction(channelId, messageId, emoji)
        );
        if (result.error) {
            // Rollback optimistic update. Repaint like removeReaction does:
            // the optimistic paint above is still on screen, so without
            // this a refused add left the reaction showing while the server
            // never recorded it. Target the channel captured before the
            // await: the reader may have switched channels since, and
            // rolling back whatever channel is current would corrupt an
            // unrelated message and leave this one optimistically painted.
            this.removeReactionLocal(messageId, emoji, channelId);
            this._renderReactions(channelId);
            window.showToast('Failed to add reaction', 'error');
        }
    },

    /**
     * Remove a reaction from a message with optimistic update.
     */
    async removeReaction(messageId, emoji) {
        if (!AppState.currentChannel?.id) return;
        const channelId = AppState.currentChannel.id;

        this.removeReactionLocal(messageId, emoji, channelId);
        this._renderReactions(channelId);

        // Idempotent DELETE: retry a transient failure once before rolling the
        // optimistic removal back.
        const result = await retryWhenTransient(
            () => PlexiAPI.removeReaction(channelId, messageId, emoji)
        );
        if (result && result.error) {
            this.restoreReactionLocal(messageId, emoji, channelId);
            this._renderReactions(channelId);
            window.showToast('Failed to remove reaction', 'error');
        }
    },

    /**
     * Put an optimistically removed reaction back. ``removeReactionLocal``
     * leaves a still-counted reaction at ``count - 1`` with ``me`` cleared and
     * drops a lone one entirely, so the restore increments or re-adds to match.
     * ``channelId`` defaults to the current channel for direct callers but the
     * request paths pass the channel they captured before awaiting.
     */
    restoreReactionLocal(messageId, emoji, channelId = AppState.currentChannel?.id) {
        if (!channelId) return;
        const messages = AppState.messages[channelId] || [];
        const message = messages.find(m => String(m.id) === String(messageId));
        if (!message) return;
        message.reactions = message.reactions || [];
        const existingReaction = message.reactions.find(r => r.emoji === emoji);
        if (!existingReaction) {
            message.reactions.push({ emoji: emoji, count: 1, me: true });
        } else {
            existingReaction.count++;
            existingReaction.me = true;
        }
        invalidateReactionAggregate(messageId);
    },

    _renderReactions(channelId) {
        // A reaction request outlives a channel switch. Repainting the channel
        // that owned the optimistic update would paint its rows over the one
        // the reader is now in; the state is still corrected for their return.
        if (String(AppState.currentChannel?.id) !== String(channelId)) return;
        if (typeof MessageUI !== 'undefined' && typeof MessageUI.renderMessages === 'function') {
            MessageUI.renderMessages(channelId, { setupMessageEventHandlers: window.setupMessageEventHandlers });
        }
    },

    /**
     * Remove reaction locally (optimistic undo). ``channelId`` defaults to the
     * current channel but the request paths pass the channel that was current
     * when the optimistic update was painted.
     */
    removeReactionLocal(messageId, emoji, channelId = AppState.currentChannel?.id) {
        if (!channelId) return;
        const messages = AppState.messages[channelId] || [];
        const message = messages.find(m => String(m.id) === String(messageId));
        if (!message?.reactions) return;

        const existingReaction = message.reactions.find(r => r.emoji === emoji);
        if (existingReaction) {
            existingReaction.count--;
            existingReaction.me = false;
            if (existingReaction.count <= 0) {
                message.reactions = message.reactions.filter(r => r.emoji !== emoji);
            }
            invalidateReactionAggregate(messageId);
        }
    },

    /**
     * Show reaction hover list for a message.
     */
    showReactionList(e, message) {
        const reactions = message.reactions || [];
        if (reactions.length === 0) return;

        const items = reactions.map(r => ({
            label: `${r.emoji} ${r.count}`,
            action: 'reaction',
            handler: () => {
                if (r.me) this.removeReaction(message.id, r.emoji);
                else this.addReaction(message.id, r.emoji);
            }
        }));

        if (typeof ContextMenu !== 'undefined') {
            ContextMenu.show(e.clientX, e.clientY, items);
        }
    }
};

// Attach to window
window.MessageReactions = MessageReactions;
window.addReaction = (messageId, emoji) => MessageReactions.addReaction(messageId, emoji);
window.removeReaction = (messageId, emoji) => MessageReactions.removeReaction(messageId, emoji);

export { MessageReactions };

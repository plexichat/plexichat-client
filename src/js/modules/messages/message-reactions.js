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
            // never recorded it.
            this.removeReactionLocal(messageId, emoji);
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

        this.removeReactionLocal(messageId, emoji);
        this._renderReactions(channelId);

        // Idempotent DELETE: retry a transient failure once before rolling the
        // optimistic removal back.
        const result = await retryWhenTransient(
            () => PlexiAPI.removeReaction(channelId, messageId, emoji)
        );
        if (result && result.error) {
            this.restoreReactionLocal(messageId, emoji);
            this._renderReactions(channelId);
            window.showToast('Failed to remove reaction', 'error');
        }
    },

    /**
     * Put an optimistically removed reaction back. ``removeReactionLocal``
     * leaves a still-counted reaction at ``count - 1`` with ``me`` cleared and
     * drops a lone one entirely, so the restore increments or re-adds to match.
     */
    restoreReactionLocal(messageId, emoji) {
        const channelId = AppState.currentChannel?.id;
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
        if (typeof MessageUI !== 'undefined' && typeof MessageUI.renderMessages === 'function') {
            MessageUI.renderMessages(channelId, { setupMessageEventHandlers: window.setupMessageEventHandlers });
        }
    },

    /**
     * Remove reaction locally (optimistic undo).
     */
    removeReactionLocal(messageId, emoji) {
        const channelId = AppState.currentChannel?.id;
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

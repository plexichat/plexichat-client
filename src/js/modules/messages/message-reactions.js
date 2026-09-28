/**
 * Message Reactions Module
 * Add/remove reactions, reaction toggling, and hover lists.
 * Extracted from message-ui.js
 */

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

        // Optimistic update
        message.reactions = message.reactions || [];
        const existingReaction = message.reactions.find(r => r.emoji === emoji);
        if (!existingReaction) {
            message.reactions.push({ emoji: emoji, count: 1, me: true });
        } else {
            existingReaction.count++;
            existingReaction.me = true;
        }

        // Re-render
        this._renderReactions(channelId);

        // API call
        try {
            const result = await PlexiAPI.addReaction(channelId, messageId, emoji);
            if (result.error) {
                // Rollback optimistic update. Repaint like removeReaction does:
                // the optimistic paint above is still on screen, so without
                // this a refused add left the reaction showing while the server
                // never recorded it.
                this.removeReactionLocal(messageId, emoji);
                this._renderReactions(channelId);
                window.showToast('Failed to add reaction', 'error');
            }
        } catch {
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

        let result;
        try {
            result = await PlexiAPI.removeReaction(channelId, messageId, emoji);
        } catch (err) {
            // A thrown call failed just as a {error} result did, so it has to
            // roll the optimistic removal back too. The old catch only
            // toasted, leaving the reaction gone on screen -- addReaction
            // already rolled back on both paths.
            result = { error: { message: err?.message || String(err) } };
        }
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

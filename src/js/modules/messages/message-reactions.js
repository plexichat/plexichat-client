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
        if (typeof MessageUI !== 'undefined' && typeof MessageUI.renderMessages === 'function') {
            MessageUI.renderMessages(channelId, { setupMessageEventHandlers: window.setupMessageEventHandlers });
        }

        // API call
        try {
            const result = await PlexiAPI.addReaction(channelId, messageId, emoji);
            if (result.error) {
                // Rollback optimistic update
                this.removeReactionLocal(messageId, emoji);
                window.showToast('Failed to add reaction', 'error');
            }
        } catch {
            this.removeReactionLocal(messageId, emoji);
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
        if (typeof MessageUI !== 'undefined' && typeof MessageUI.renderMessages === 'function') {
            MessageUI.renderMessages(channelId, { setupMessageEventHandlers: window.setupMessageEventHandlers });
        }

        try {
            const result = await PlexiAPI.removeReaction(channelId, messageId, emoji);
            if (result.error) {
                // Rollback
                const messages = AppState.messages[channelId] || [];
                const message = messages.find(m => String(m.id) === String(messageId));
                if (message) {
                    message.reactions = message.reactions || [];
                    const existingReaction = message.reactions.find(r => r.emoji === emoji);
                    if (!existingReaction) {
                        message.reactions.push({ emoji: emoji, count: 1, me: true });
                    } else {
                        existingReaction.count++;
                        existingReaction.me = true;
                    }
                }
                if (typeof MessageUI !== 'undefined') MessageUI.renderMessages(channelId, { setupMessageEventHandlers: window.setupMessageEventHandlers });
                window.showToast('Failed to remove reaction', 'error');
            }
        } catch {
            window.showToast('Failed to remove reaction', 'error');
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

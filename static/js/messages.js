/**
 * Plexichat Message Handling
 * Bridge for functional modules to legacy global scripts.
 */

(function() {
    const state = window.MessageState;
    const ui = window.MessageUI;
    const scroller = window.MessageScroller;

    if (!state || !ui || !scroller) {
        console.warn("Message modules not fully loaded during bridge initialization");
        return;
    }

    // Legacy property bridges
    window.messagesFetchedAt = state.messagesFetchedAt;
    window.MESSAGES_CACHE_TTL_MS = state.MESSAGES_CACHE_TTL_MS;

    // Message State Bridge
    window.getAuthorPresence = (authorId) => state.getAuthorPresence(authorId);
    window.setMessagesCacheTTL = (ttlMs) => state.setCacheTTL(ttlMs);
    
    // Core Message Loading Bridge
    window.loadMessages = (channelId) => state.loadMessages(
        channelId, 
        (id) => ui.renderMessages(id, { setupMessageEventHandlers: window.setupMessageEventHandlers }),
        (force) => scroller.scrollToBottom(force)
    );

    // Messaging Operations
    window.deleteMessage = (messageId) => state.deleteMessage(messageId, {
        onMessageDeleteRender: (data) => {
            const activeChannelId = AppState.currentChannel?.id;
            const eventChannelId = data.channel_id;
            if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
                window.renderMessages(activeChannelId);
            }
        }
    });

    window.sendMessage = (...args) => state.sendMessage(...args);
    window.editMessage = (...args) => state.editMessage(...args);
    window.addReaction = (...args) => state.addReaction(...args);
    window.removeReaction = (...args) => state.removeReaction(...args);
    window.toggleReaction = (...args) => state.toggleReaction(...args);
    window.pinMessage = (...args) => state.pinMessage(...args);
    window.unpinMessage = (...args) => state.unpinMessage(...args);
    window.searchMessages = (...args) => state.searchMessages(...args);
    window.voteOnPoll = (...args) => state.voteOnPoll(...args);
    window.fetchPollResults = (...args) => state.fetchPollResults(...args);

    // Event Handlers
    window.handleNewMessage = (data) => state.handleNewMessage(data, {
        onNewMessageRender: (msg) => {
            const list = document.getElementById("messages-list");
            if (!list) return;
            const wasAtBottom = scroller.isNearBottom(list.parentElement, 150);
            list.querySelector(".no-messages")?.remove();
            const msgEl = ui.createMessageElement(msg, AppState.messages[msg.channel_id], AppState.messages[msg.channel_id].length - 1, { setupMessageEventHandlers: window.setupMessageEventHandlers });
            list.appendChild(msgEl);
            const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
            const isOwnMessage = String(msg.author_id) === myId || msg._isOwnMessage;
            if (wasAtBottom || isOwnMessage) {
                scroller.scrollToBottom(true);
                if (!isOwnMessage && document.hasFocus()) setTimeout(() => PlexiAPI.acknowledgeMessages(msg.channel_id, msg.id), 100);
            } else {
                state.incrementUnreadBelow();
            }
        }
    });

    window.handleMessageUpdate = (data) => state.handleMessageUpdate(data, {
        onMessageUpdateRender: (msg, index) => {
            const el = document.querySelector(`[data-message-id="${msg.id}"]`);
            if (el) {
                const newEl = ui.createMessageElement(msg, AppState.messages[msg.channel_id], index, { setupMessageEventHandlers: window.setupMessageEventHandlers });
                el.replaceWith(newEl);
            }
        }
    });

    window.handleMessageDelete = (data) => state.handleMessageDelete(data, {
        onMessageDeleteRender: (data) => {
            if (String(AppState.currentChannel?.id) === String(data.channel_id)) {
                window.renderMessages(data.channel_id);
            }
        }
    });

    // UI Rendering Bridge
    window.renderMessages = (channelId, options) => ui.renderMessages(channelId, options);
    window.renderMessage = (message, messages, index, options) => ui.createMessageElement(message, messages, index, options);
})();

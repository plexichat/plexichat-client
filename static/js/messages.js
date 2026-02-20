/**
 * PlexiChat Message Handling
 * Bridge for functional modules to legacy global scripts.
 */

// Bridge for functional modules to legacy global scripts.
(function() {
    const MessageState = window.MessageState;
    const MessageUI = window.MessageUI;
    const MessageScroller = window.MessageScroller;

    if (!MessageState || !MessageUI || !MessageScroller) {
        return; // Wait for modules to load
    }

    // Legacy property bridges
    window.messagesFetchedAt = MessageState.messagesFetchedAt;
    window.MESSAGES_CACHE_TTL_MS = MessageState.MESSAGES_CACHE_TTL_MS;

    // Message State Bridge
    window.getAuthorPresence = (authorId) => MessageState.getAuthorPresence(authorId);
    window.setMessagesCacheTTL = (ttlMs) => MessageState.setCacheTTL(ttlMs);
})();
window.loadMessages = (channelId) => MessageState.loadMessages(
    channelId, 
    (id) => MessageUI.renderMessages(id, { setupMessageEventHandlers: window.setupMessageEventHandlers }),
    (force) => MessageScroller.scrollToBottom(force)
);
window.deleteMessage = (messageId) => MessageState.deleteMessage(messageId, {
    onMessageDeleteRender: (data) => {
        const activeChannelId = AppState.currentChannel?.id;
        const eventChannelId = data.channel_id;
        if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
            window.renderMessages(activeChannelId);
        }
    }
});
window.sendMessage = (...args) => MessageState.sendMessage(...args);
window.editMessage = (...args) => MessageState.editMessage(...args);
window.addReaction = (...args) => MessageState.addReaction(...args);
window.removeReaction = (...args) => MessageState.removeReaction(...args);
window.toggleReaction = (...args) => MessageState.toggleReaction(...args);
window.pinMessage = (...args) => MessageState.pinMessage(...args);
window.unpinMessage = (...args) => MessageState.unpinMessage(...args);
window.searchMessages = (...args) => MessageState.searchMessages(...args);
window.voteOnPoll = (...args) => MessageState.voteOnPoll(...args);
window.fetchPollResults = (...args) => MessageState.fetchPollResults(...args);
window.handleNewMessage = (data) => MessageState.handleNewMessage(data, {
    onNewMessageRender: (msg) => {
        const list = document.getElementById("messages-list");
        if (!list) return;
        const wasAtBottom = MessageScroller.isNearBottom(list.parentElement, 150);
        list.querySelector(".no-messages")?.remove();
        const msgEl = MessageUI.createMessageElement(msg, AppState.messages[msg.channel_id], AppState.messages[msg.channel_id].length - 1, { setupMessageEventHandlers: window.setupMessageEventHandlers });
        list.appendChild(msgEl);
        const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
        const isOwnMessage = String(msg.author_id) === myId || msg._isOwnMessage;
        if (wasAtBottom || isOwnMessage) {
            MessageScroller.scrollToBottom(true);
            if (!isOwnMessage && document.hasFocus()) setTimeout(() => PlexiAPI.acknowledgeMessages(msg.channel_id, msg.id), 100);
        } else {
            MessageState.incrementUnreadBelow();
        }
    }
});
window.handleMessageUpdate = (data) => MessageState.handleMessageUpdate(data, {
    onMessageUpdateRender: (msg, index) => {
        const el = document.querySelector(`[data-message-id="${msg.id}"]`);
        if (el) {
            const newEl = MessageUI.createMessageElement(msg, AppState.messages[msg.channel_id], index, { setupMessageEventHandlers: window.setupMessageEventHandlers });
            el.replaceWith(newEl);
        }
    }
});
window.handleMessageDelete = (data) => MessageState.handleMessageDelete(data, {
    onMessageDeleteRender: (data) => {
        if (String(AppState.currentChannel?.id) === String(data.channel_id)) {
            window.renderMessages(data.channel_id);
        }
    }
});
window.handleMessageAck = (data) => MessageState.handleMessageAck(data);
window.handleReactionAdd = (data) => MessageState.handleReactionAdd(data, (msg) => {
    const el = document.querySelector(`[data-message-id="${msg.id}"]`);
    if (el) {
        const newEl = MessageUI.createMessageElement(msg, AppState.messages[msg.channel_id], AppState.messages[msg.channel_id].indexOf(msg), { setupMessageEventHandlers: window.setupMessageEventHandlers });
        el.replaceWith(newEl);
    }
});
window.handleReactionRemove = (data) => MessageState.handleReactionRemove(data, (msg) => {
    const el = document.querySelector(`[data-message-id="${msg.id}"]`);
    if (el) {
        const newEl = MessageUI.createMessageElement(msg, AppState.messages[msg.channel_id], AppState.messages[msg.channel_id].indexOf(msg), { setupMessageEventHandlers: window.setupMessageEventHandlers });
        el.replaceWith(newEl);
    }
});
window.handleTypingStart = (data) => MessageState.handleTypingStart(data);
window.handleTypingStop = (data) => MessageState.handleTypingStop(data);
window.sendTypingIndicator = () => MessageState.sendTypingIndicator();
window.stopTypingIndicator = () => MessageState.stopTypingIndicator();
window.clearTypingStateForChannel = (id) => MessageState.clearTypingStateForChannel(id);
window.clearAllTypingState = () => MessageState.clearAllTypingState();
window.incrementUnreadBelow = () => MessageState.incrementUnreadBelow();

// Message UI Bridge
window.renderMessages = (id) => MessageUI.renderMessages(id, { setupMessageEventHandlers: window.setupMessageEventHandlers });
window.renderFullConversation = (id) => MessageUI.renderFullConversation(id, { setupMessageEventHandlers: window.setupMessageEventHandlers });
window.createMessageHTML = (...args) => MessageUI.createMessageHTML(...args);
window.renderEmoji = (...args) => MessageUI.renderEmoji(...args);
window.renderEmbeds = (...args) => MessageUI.renderEmbeds(...args);
window.renderMessageContent = (...args) => MessageUI.renderMessageContent(...args);
window.renderAttachment = (...args) => MessageUI.renderAttachment(...args);
window.showMessageContextMenu = (...args) => MessageUI.showMessageContextMenu(...args);
window.showPinnedMessages = () => MessageUI.showPinnedMessages();
window.showPinnedMessagesModal = (...args) => MessageUI.showPinnedMessagesModal(...args);
window.showSearchModal = () => MessageUI.showSearchModal();
window.renderSearchResults = (...args) => MessageUI.renderSearchResults(...args);
window.updateTypingIndicator = () => MessageUI.updateTypingIndicator();
window.fetchTextPreview = (...args) => MessageUI.fetchTextPreview(...args);
window.openPdfPreview = (...args) => MessageUI.openPdfPreview(...args);
window.showReportMessageModal = (...args) => MessageUI.showReportMessageModal(...args);
window.showReportContentModal = (...args) => MessageUI.showReportContentModal(...args);
window.showReportImageModal = (...args) => MessageUI.showReportImageModal(...args);
window.showReadersList = (...args) => MessageUI.showReadersList(...args);

// Message Scroller Bridge
window.scrollToBottom = (force) => MessageScroller.scrollToBottom(force);
window.isNearBottom = (c, t) => MessageScroller.isNearBottom(c, t);
window.setupScrollListener = (l) => MessageScroller.setupScrollListener(l, async (container) => {
    const channelId = AppState.currentChannel?.id;
    const messages = AppState.messages[channelId] || [];
    if (channelId && messages.length >= 50) {
        const oldestMsgId = messages[0].id;
        try {
            const result = await PlexiAPI.getMessages(channelId, 50, oldestMsgId);
            if (result && !result.error && Array.isArray(result) && result.length > 0) {
                const olderMessages = result.sort((a, b) => a.created_at - b.created_at);
                const oldScrollHeight = container.scrollHeight;
                const oldScrollTop = container.scrollTop;
                AppState.messages[channelId] = [...olderMessages, ...messages];
                window.renderMessages(channelId);
                container.scrollTop = oldScrollTop + (container.scrollHeight - oldScrollHeight);
            }
        } catch (e) { console.error(e); }
    }
});

// Event Handler Helper (Must be global)
window.setupMessageEventHandlers = (element, message) => {
    const emojiBtn = element.querySelector(".emoji-btn");
    const replyBtn = element.querySelector(".reply-btn");
    const editBtn = element.querySelector(".edit-btn");
    const deleteBtn = element.querySelector(".delete-btn");

    emojiBtn?.addEventListener("click", (e) => {
        const rect = e.target.getBoundingClientRect();
        window.EmojiPicker?.show(rect.left, rect.top, (emoji) => window.addReaction(message.id, emoji), AppState.currentServer?.id);
    });

    replyBtn?.addEventListener("click", () => window.setReplyTo(message));
    editBtn?.addEventListener('click', () => window.startEditMessage(message));
    deleteBtn?.addEventListener('click', () => window.deleteMessage(message.id));

    const statusIcon = element.querySelector(".status-icon");
    if (statusIcon) {
        statusIcon.addEventListener("mouseenter", (e) => {
            window.showStatusTooltip(e, message);
        });
        statusIcon.addEventListener("mouseleave", () => {
            document.querySelector(".status-tooltip")?.remove();
        });
        statusIcon.addEventListener("click", (e) => {
            e.stopPropagation();
            document.querySelector(".status-tooltip")?.remove();
            if (message.read_count > 0) {
                window.showReadersList(message);
            }
        });
    }

    element.querySelectorAll(".reaction").forEach(el => el.addEventListener("click", () => window.toggleReaction(message.id, el.dataset.emoji)));

    const pollContainer = element.querySelector(".message-poll");
    if (pollContainer && message.poll) {
        const pollId = message.poll.id || message.poll.poll_id;
        const isEnded = message.poll.is_ended;
        const userVoted = message.poll_results?.user_voted;
        const resultsBtn = pollContainer.querySelector(".poll-results-btn");
        resultsBtn?.addEventListener("click", async (e) => {
            e.stopPropagation();
            if (!pollId) return;
            resultsBtn.disabled = true;
            await window.fetchPollResults(message.id, pollId);
            resultsBtn.disabled = false;
        });
        if (message.poll.allow_multiple_choice) {
            const submitBtn = pollContainer.querySelector(".poll-vote-submit");
            submitBtn?.addEventListener("click", async (e) => {
                e.stopPropagation();
                if (!pollId || isEnded || userVoted) return;
                const selected = Array.from(pollContainer.querySelectorAll(".poll-option-checkbox:checked"))
                    .map(el => el.dataset.optionId)
                    .filter(Boolean);
                if (selected.length === 0) {
                    showToast("Select at least one option", "error");
                    return;
                }
                submitBtn.disabled = true;
                await window.voteOnPoll(message.id, pollId, selected);
                submitBtn.disabled = false;
            });
        } else {
            pollContainer.querySelectorAll(".poll-option-button").forEach(btn => btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                if (!pollId || isEnded || userVoted || btn.disabled) return;
                const optionId = btn.dataset.optionId;
                if (!optionId) return;
                btn.disabled = true;
                await window.voteOnPoll(message.id, pollId, [optionId]);
                btn.disabled = false;
            }));
        }
    }

    element.querySelectorAll(".attachment-report-btn").forEach(btn => btn.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const all = element.querySelectorAll(".attachment-image");
        const idx = Array.from(all).indexOf(btn.closest(".attachment-image"));
        const reportMsg = { ...message, attachments: Array.from(all).map((att, i) => ({ url: att.dataset.attachmentUrl, filename: att.dataset.attachmentFilename, hash: att.dataset.attachmentHash || message.attachments?.[i]?.hash || null })) };
        window.showReportImageModal(reportMsg, idx >= 0 ? idx : 0);
    }));

    element.querySelectorAll(".join-server-btn").forEach(btn => btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (typeof window.joinServer === 'function') {
            btn.disabled = true; btn.textContent = 'Joining...';
            if (await window.joinServer(btn.dataset.inviteCode)) { btn.textContent = 'Joined!'; btn.classList.add('success'); }
            else { btn.textContent = 'Join Server'; btn.disabled = false; }
        }
    }));

    element.querySelectorAll(".clickable-pdf").forEach(card => card.addEventListener("click", (e) => {
        e.stopPropagation();
        window.openPdfPreview(card.dataset.url, card.dataset.filename);
    }));

    element.querySelector(".message-reply-ref")?.addEventListener("click", (e) => {
        e.stopPropagation();
        window.scrollToMessage(e.currentTarget.dataset.replyId);
    });

    const openProfile = () => {
        if (typeof window.showMemberProfile === "function") {
            window.showMemberProfile({ user_id: message.author_id, id: message.author_id, username: message.author_username, avatar_url: message.author_avatar_url });
        }
    };
    element.querySelector(".clickable-author")?.addEventListener("click", openProfile);
    element.querySelector(".clickable-avatar")?.addEventListener("click", openProfile);
    element.addEventListener("contextmenu", (e) => window.showMessageContextMenu(e, message));
};

// Functions that stayed in messages.js or are UI interactions
window.setReplyTo = (message) => {
    AppState.replyingTo = message;
    let indicator = document.querySelector(".reply-indicator");
    if (!indicator) {
        indicator = document.createElement("div"); indicator.className = "reply-indicator";
        document.getElementById("message-input-container")?.prepend(indicator);
    }
    indicator.innerHTML = `<span>Replying to</span><span class="reply-author">${escapeHtml(message.author_username || "Unknown")}</span><span class="reply-content">${escapeHtml((message.content || "").substring(0, 50))}</span><button class="cancel-reply">&times;</button>`;
    indicator.querySelector(".cancel-reply").addEventListener("click", window.clearReplyTo);
    document.getElementById("message-input")?.focus();
};

window.clearReplyTo = () => { AppState.replyingTo = null; document.querySelector(".reply-indicator")?.remove(); };

window.startEditMessage = (message) => {
    AppState.editingMessage = message;
    const input = document.getElementById("message-input"), container = document.getElementById("message-input-container");
    if (input) { input.value = message.content || ""; input.focus(); input.dataset.editId = message.id; }
    if (container) {
        container.classList.add("editing-mode");
        container.querySelector(".edit-indicator")?.remove();
        const indicator = document.createElement("div"); indicator.className = "edit-indicator";
        indicator.innerHTML = `<span class="edit-indicator-text"><svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>Editing message</span><button type="button" class="cancel-edit" title="Cancel edit">✕</button>`;
        container.prepend(indicator);
        indicator.querySelector(".cancel-edit").addEventListener("click", window.cancelEdit);
    }
    document.querySelectorAll(".message.editing").forEach(el => el.classList.remove("editing"));
    document.querySelector(`[data-message-id="${message.id}"]`)?.classList.add("editing");
};

window.cancelEdit = () => {
    AppState.editingMessage = null;
    const input = document.getElementById("message-input"), container = document.getElementById("message-input-container");
    if (input) { input.value = ""; delete input.dataset.editId; }
    if (container) { container.classList.remove("editing-mode"); container.querySelector(".edit-indicator")?.remove(); }
    document.querySelectorAll(".message.editing").forEach(el => el.classList.remove("editing"));
};

window.showStatusTooltip = (e, message) => {
    document.querySelector(".status-tooltip")?.remove();
    const tooltip = document.createElement("div");
    tooltip.className = "status-tooltip";
    
    let content = "";
    if (message.read_count > 0) {
        const readers = (message.read_by || []).map(u => u.username || u).join(", ");
        content = `
            <div class="tooltip-status"><strong>Read</strong></div>
            <div class="tooltip-readers">${readers || "Read by others"}</div>
            <div class="tooltip-click-hint">Click to see full list</div>
        `;
    } else if (message.delivery_count > 0) {
        content = `
            <div class="tooltip-status"><strong>Delivered</strong></div>
            <div class="tooltip-readers">Message reached their device</div>
        `;
    } else {
        content = `<div class="tooltip-status"><strong>Sent</strong></div>`;
    }
    
    tooltip.innerHTML = content;
    document.body.appendChild(tooltip);
    
    const rect = e.target.getBoundingClientRect();
    tooltip.style.left = `${rect.left}px`;
    tooltip.style.top = `${rect.top - tooltip.offsetHeight - 10}px`;
};

window.scrollToMessage = (messageId) => {
    let el = document.querySelector(`[data-message-id="${messageId}"]`);
    if (!el && AppState.currentChannel) {
        if (AppState.messages[AppState.currentChannel.id]?.find(m => String(m.id) === String(messageId))) {
            window.renderFullConversation(AppState.currentChannel.id);
            el = document.querySelector(`[data-message-id="${messageId}"]`);
        }
    }
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("highlight"); setTimeout(() => el.classList.remove("highlight"), 2500); }
    else showToast("Original message not found", "info");
};

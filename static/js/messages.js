/**
 * PlexiChat Message Handling
 */

async function loadMessages(channelId) {
    const list = document.getElementById('messages-list');
    if (!list) return;
    
    const cached = await getCachedMessages(channelId);
    if (cached.length > 0) {
        AppState.messages[channelId] = cached;
        renderMessages(channelId);
    }
    
    const result = await PlexiAPI.getMessages(channelId, 50);
    if (result.error) {
        if (cached.length === 0) {
            list.innerHTML = '<div class="no-messages">Failed to load messages</div>';
        }
        return;
    }
    
    const messages = Array.isArray(result) ? result : [];
    messages.sort((a, b) => a.created_at - b.created_at);
    
    AppState.messages[channelId] = messages;
    await cacheMessages(channelId, messages);
    renderMessages(channelId);
    
    list.scrollTop = list.scrollHeight;
}

function renderMessages(channelId) {
    const list = document.getElementById('messages-list');
    if (!list) return;
    
    const messages = AppState.messages[channelId] || [];
    
    if (messages.length === 0) {
        list.innerHTML = '<div class="no-messages">No messages yet. Start the conversation!</div>';
        return;
    }
    
    list.innerHTML = messages.map(msg => createMessageHTML(msg)).join('');
    
    list.querySelectorAll('.message').forEach(el => {
        const msgId = el.dataset.messageId;
        const msg = messages.find(m => m.id === msgId);
        if (msg) setupMessageEventHandlers(el, msg);
    });
}

function createMessageHTML(message) {
    const isOwn = message.author_id === AppState.currentUser?.id;
    const edited = message.edited_at ? '<span class="message-edited">(edited)</span>' : '';
    
    let replyRef = '';
    if (message.reply_to_id) {
        const replyMsg = AppState.messages[AppState.currentChannel?.id]?.find(m => m.id === message.reply_to_id);
        if (replyMsg) {
            replyRef = `<div class="message-reply-ref" data-reply-id="${message.reply_to_id}">
                <span class="reply-author">${escapeHtml(replyMsg.author_username || 'Unknown')}</span>
                <span class="reply-preview">${escapeHtml((replyMsg.content || '').substring(0, 50))}${replyMsg.content?.length > 50 ? '...' : ''}</span>
            </div>`;
        }
    }
    
    let reactions = '';
    if (message.reactions && message.reactions.length > 0) {
        reactions = `<div class="message-reactions">
            ${message.reactions.map(r => `
                <div class="reaction ${r.me ? 'me' : ''}" data-emoji="${r.emoji}">
                    <span>${r.emoji}</span>
                    <span class="reaction-count">${r.count}</span>
                </div>
            `).join('')}
        </div>`;
    }
    
    return `
        <div class="message" data-message-id="${message.id}">
            <div class="message-avatar" style="background: ${getAvatarColor(message.author_id)}"></div>
            <div class="message-content">
                ${replyRef}
                <div class="message-header">
                    <span class="message-author">${escapeHtml(message.author_username || 'Unknown User')}</span>
                    <span class="message-timestamp">${formatTimestamp(message.created_at)}</span>
                </div>
                <div class="message-text">${escapeHtml(message.content || '')}${edited}</div>
                ${reactions}
            </div>
            <div class="message-actions">
                <button class="icon-btn emoji-btn" title="Add Reaction">😀</button>
                <button class="icon-btn reply-btn" title="Reply">↩</button>
                ${isOwn ? '<button class="icon-btn edit-btn" title="Edit">✏️</button>' : ''}
                ${isOwn ? '<button class="icon-btn delete-btn" title="Delete">🗑️</button>' : ''}
            </div>
        </div>
    `;
}

function setupMessageEventHandlers(element, message) {
    const emojiBtn = element.querySelector('.emoji-btn');
    const replyBtn = element.querySelector('.reply-btn');
    const editBtn = element.querySelector('.edit-btn');
    const deleteBtn = element.querySelector('.delete-btn');
    
    emojiBtn?.addEventListener('click', (e) => {
        const rect = e.target.getBoundingClientRect();
        EmojiPicker.show(rect.left, rect.top, (emoji) => addReaction(message.id, emoji));
    });
    
    replyBtn?.addEventListener('click', () => setReplyTo(message));
    editBtn?.addEventListener('click', () => startEditMessage(message));
    deleteBtn?.addEventListener('click', () => deleteMessage(message.id));
    
    element.querySelectorAll('.reaction').forEach(el => {
        el.addEventListener('click', () => toggleReaction(message.id, el.dataset.emoji));
    });
    
    const replyRef = element.querySelector('.message-reply-ref');
    replyRef?.addEventListener('click', () => scrollToMessage(replyRef.dataset.replyId));
    
    element.addEventListener('contextmenu', (e) => showMessageContextMenu(e, message));
}

function showMessageContextMenu(e, message) {
    e.preventDefault();
    const isOwn = message.author_id === AppState.currentUser?.id;
    
    const items = [
        { label: 'Reply', action: 'reply', handler: () => setReplyTo(message) },
        { label: 'Add Reaction', action: 'react', handler: () => {
            EmojiPicker.show(e.clientX, e.clientY, (emoji) => addReaction(message.id, emoji));
        }},
        { label: 'Copy Text', action: 'copy', handler: () => {
            navigator.clipboard.writeText(message.content || '');
            showToast('Copied to clipboard', 'success');
        }},
        { label: 'Copy Message ID', action: 'copy-id', handler: () => {
            navigator.clipboard.writeText(message.id);
            showToast('Message ID copied', 'success');
        }}
    ];
    
    if (isOwn) {
        items.push({ separator: true });
        items.push({ label: 'Edit', action: 'edit', handler: () => startEditMessage(message) });
        items.push({ label: 'Delete', action: 'delete', danger: true, handler: () => deleteMessage(message.id) });
    }
    
    ContextMenu.show(e.clientX, e.clientY, items);
}

async function sendMessage(content, replyToId = null) {
    if (!AppState.currentChannel) return;
    
    const result = await PlexiAPI.sendMessage(AppState.currentChannel.id, content, replyToId);
    if (result.error) {
        showToast('Failed to send message: ' + result.error.message, 'error');
        return;
    }
    
    // Add message to UI immediately (the server returns the created message)
    if (result && result.id) {
        handleNewMessage(result);
    }
    
    clearReplyTo();
}

async function editMessage(messageId, content) {
    if (!AppState.currentChannel) return;
    
    const result = await PlexiAPI.editMessage(AppState.currentChannel.id, messageId, content);
    if (result.error) {
        showToast('Failed to edit message: ' + result.error.message, 'error');
        return;
    }
    
    // Update message in UI
    if (result && result.id) {
        handleMessageUpdate(result);
    }
    
    AppState.editingMessage = null;
    showToast('Message edited', 'success');
}

async function deleteMessage(messageId) {
    if (!AppState.currentChannel) return;
    if (!confirm('Delete this message?')) return;
    
    const result = await PlexiAPI.deleteMessage(AppState.currentChannel.id, messageId);
    if (result.error) {
        showToast('Failed to delete message: ' + result.error.message, 'error');
        return;
    }
    
    // Remove message from UI
    handleMessageDelete({ id: messageId, channel_id: AppState.currentChannel.id });
    
    showToast('Message deleted', 'success');
}

async function addReaction(messageId, emoji) {
    if (!AppState.currentChannel) return;
    
    const result = await PlexiAPI.addReaction(AppState.currentChannel.id, messageId, emoji);
    if (result.error) {
        showToast('Failed to add reaction: ' + result.error.message, 'error');
    }
}

async function removeReaction(messageId, emoji) {
    if (!AppState.currentChannel) return;
    
    const result = await PlexiAPI.removeReaction(AppState.currentChannel.id, messageId, emoji);
    if (result.error) {
        showToast('Failed to remove reaction: ' + result.error.message, 'error');
    }
}

async function toggleReaction(messageId, emoji) {
    if (!AppState.currentChannel) return;
    
    const messages = AppState.messages[AppState.currentChannel.id] || [];
    const message = messages.find(m => m.id === messageId);
    const reaction = message?.reactions?.find(r => r.emoji === emoji);
    
    if (reaction?.me) {
        await removeReaction(messageId, emoji);
    } else {
        await addReaction(messageId, emoji);
    }
}

function setReplyTo(message) {
    AppState.replyingTo = message;
    
    let indicator = document.querySelector('.reply-indicator');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.className = 'reply-indicator';
        const inputContainer = document.getElementById('message-input-container');
        inputContainer?.insertBefore(indicator, inputContainer.firstChild);
    }
    
    indicator.innerHTML = `
        <span>Replying to</span>
        <span class="reply-author">${escapeHtml(message.author_username || 'Unknown')}</span>
        <span class="reply-content">${escapeHtml((message.content || '').substring(0, 50))}</span>
        <button class="cancel-reply">&times;</button>
    `;
    
    indicator.querySelector('.cancel-reply').addEventListener('click', clearReplyTo);
    document.getElementById('message-input')?.focus();
}

function clearReplyTo() {
    AppState.replyingTo = null;
    document.querySelector('.reply-indicator')?.remove();
}

function startEditMessage(message) {
    AppState.editingMessage = message;
    const input = document.getElementById('message-input');
    if (input) {
        input.value = message.content || '';
        input.focus();
        input.dataset.editId = message.id;
    }
}

function scrollToMessage(messageId) {
    const el = document.querySelector(`[data-message-id="${messageId}"]`);
    if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('highlight');
        setTimeout(() => el.classList.remove('highlight'), 2000);
    }
}

function handleNewMessage(data) {
    const channelId = data.channel_id;
    if (!AppState.messages[channelId]) {
        AppState.messages[channelId] = [];
    }
    
    if (!AppState.messages[channelId].find(m => m.id === data.id)) {
        AppState.messages[channelId].push(data);
        
        if (AppState.currentChannel?.id === channelId) {
            const list = document.getElementById('messages-list');
            if (list) {
                const wasAtBottom = list.scrollHeight - list.scrollTop <= list.clientHeight + 100;
                
                const msgEl = document.createElement('div');
                msgEl.innerHTML = createMessageHTML(data);
                const messageDiv = msgEl.firstElementChild;
                setupMessageEventHandlers(messageDiv, data);
                list.appendChild(messageDiv);
                
                if (wasAtBottom) {
                    list.scrollTop = list.scrollHeight;
                }
            }
        }
        
        cacheMessages(channelId, [data]);
    }
    
    // Clear typing indicator for the message author
    if (AppState.typingUsers[channelId]?.[data.author_id]) {
        const entry = AppState.typingUsers[channelId][data.author_id];
        if (entry.timeoutId) clearTimeout(entry.timeoutId);
        delete AppState.typingUsers[channelId][data.author_id];
        updateTypingIndicator();
    }
}

function handleMessageUpdate(data) {
    const channelId = data.channel_id;
    if (!AppState.messages[channelId]) return;
    
    const index = AppState.messages[channelId].findIndex(m => m.id === data.id);
    if (index !== -1) {
        AppState.messages[channelId][index] = { ...AppState.messages[channelId][index], ...data };
        
        if (AppState.currentChannel?.id === channelId) {
            const el = document.querySelector(`[data-message-id="${data.id}"]`);
            if (el) {
                const newEl = document.createElement('div');
                newEl.innerHTML = createMessageHTML(AppState.messages[channelId][index]);
                const messageDiv = newEl.firstElementChild;
                setupMessageEventHandlers(messageDiv, AppState.messages[channelId][index]);
                el.replaceWith(messageDiv);
            }
        }
    }
}

function handleMessageDelete(data) {
    const channelId = data.channel_id;
    if (!AppState.messages[channelId]) return;
    
    AppState.messages[channelId] = AppState.messages[channelId].filter(m => m.id !== data.id);
    
    if (AppState.currentChannel?.id === channelId) {
        document.querySelector(`[data-message-id="${data.id}"]`)?.remove();
    }
}

function handleReactionAdd(data) {
    const channelId = data.channel_id;
    if (!AppState.messages[channelId]) return;
    
    const message = AppState.messages[channelId].find(m => m.id === data.message_id);
    if (!message) return;
    
    if (!message.reactions) message.reactions = [];
    
    const existing = message.reactions.find(r => r.emoji === data.emoji);
    if (existing) {
        existing.count++;
        if (data.user_id === AppState.currentUser?.id) existing.me = true;
    } else {
        message.reactions.push({
            emoji: data.emoji,
            count: 1,
            me: data.user_id === AppState.currentUser?.id
        });
    }
    
    if (AppState.currentChannel?.id === channelId) {
        const el = document.querySelector(`[data-message-id="${data.message_id}"]`);
        if (el) {
            const newEl = document.createElement('div');
            newEl.innerHTML = createMessageHTML(message);
            const messageDiv = newEl.firstElementChild;
            setupMessageEventHandlers(messageDiv, message);
            el.replaceWith(messageDiv);
        }
    }
}

function handleReactionRemove(data) {
    const channelId = data.channel_id;
    if (!AppState.messages[channelId]) return;
    
    const message = AppState.messages[channelId].find(m => m.id === data.message_id);
    if (!message || !message.reactions) return;
    
    const existing = message.reactions.find(r => r.emoji === data.emoji);
    if (existing) {
        existing.count--;
        if (data.user_id === AppState.currentUser?.id) existing.me = false;
        if (existing.count <= 0) {
            message.reactions = message.reactions.filter(r => r.emoji !== data.emoji);
        }
    }
    
    if (AppState.currentChannel?.id === channelId) {
        const el = document.querySelector(`[data-message-id="${data.message_id}"]`);
        if (el) {
            const newEl = document.createElement('div');
            newEl.innerHTML = createMessageHTML(message);
            const messageDiv = newEl.firstElementChild;
            setupMessageEventHandlers(messageDiv, message);
            el.replaceWith(messageDiv);
        }
    }
}

function handleTypingStart(data) {
    if (data.channel_id !== AppState.currentChannel?.id) return;
    if (data.user_id === AppState.currentUser?.id) return;
    
    if (!AppState.typingUsers[data.channel_id]) {
        AppState.typingUsers[data.channel_id] = {};
    }
    
    // Clear any existing timeout for this user
    const existingEntry = AppState.typingUsers[data.channel_id][data.user_id];
    if (existingEntry?.timeoutId) {
        clearTimeout(existingEntry.timeoutId);
    }
    
    // Set timeout to clear typing indicator after 5 seconds
    const timeoutId = setTimeout(() => {
        if (AppState.typingUsers[data.channel_id]?.[data.user_id]) {
            delete AppState.typingUsers[data.channel_id][data.user_id];
            updateTypingIndicator();
        }
    }, 5000);
    
    AppState.typingUsers[data.channel_id][data.user_id] = {
        username: data.username || 'Someone',
        timestamp: Date.now(),
        timeoutId: timeoutId
    };
    
    updateTypingIndicator();
}

function updateTypingIndicator() {
    let indicator = document.querySelector('.typing-indicator');
    const channelId = AppState.currentChannel?.id;
    const typingUsers = channelId ? Object.values(AppState.typingUsers[channelId] || {}) : [];
    
    if (typingUsers.length === 0) {
        indicator?.remove();
        return;
    }
    
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.className = 'typing-indicator';
        const inputContainer = document.getElementById('message-input-container');
        inputContainer?.parentNode?.insertBefore(indicator, inputContainer);
    }
    
    const names = typingUsers.map(u => u.username);
    let text = '';
    if (names.length === 1) {
        text = `${names[0]} is typing`;
    } else if (names.length === 2) {
        text = `${names[0]} and ${names[1]} are typing`;
    } else {
        text = `${names.length} people are typing`;
    }
    
    indicator.innerHTML = `
        <div class="typing-dots"><span></span><span></span><span></span></div>
        <span>${text}</span>
    `;
}

let typingTimeout = null;
function sendTypingIndicator() {
    if (!AppState.currentChannel) return;
    if (typingTimeout) return;
    
    PlexiAPI.triggerTyping(AppState.currentChannel.id);
    
    typingTimeout = setTimeout(() => {
        typingTimeout = null;
    }, 5000);
}

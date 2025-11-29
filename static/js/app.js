/**
 * PlexiChat Web Client - Main Application
 */

// State
const state = {
    user: null,
    servers: [],
    currentServer: null,
    currentChannel: null,
    channels: [],
    messages: [],
    relationships: [],
    socket: null
};

// DOM Elements
const elements = {
    serverList: document.getElementById('server-list'),
    channelList: document.getElementById('channel-list'),
    channelHeader: document.getElementById('channel-header'),
    contentHeader: document.getElementById('content-header'),
    contentTitle: document.getElementById('content-title'),
    messagesList: document.getElementById('messages-list'),
    messagesContainer: document.getElementById('messages-container'),
    welcomeScreen: document.getElementById('welcome-screen'),
    messageInputContainer: document.getElementById('message-input-container'),
    messageInput: document.getElementById('message-input'),
    messageForm: document.getElementById('message-form'),
    usernameDisplay: document.getElementById('username-display'),
    statusDisplay: document.getElementById('status-display'),
    userAvatar: document.getElementById('user-avatar'),
    membersSidebar: document.getElementById('members-sidebar'),
    membersList: document.getElementById('members-list'),
    toastContainer: document.getElementById('toast-container'),
    contextMenu: document.getElementById('context-menu'),
    emojiPicker: document.getElementById('emoji-picker'),
    emojiGrid: document.getElementById('emoji-grid')
};

// Common emojis
const commonEmojis = ['👍', '❤️', '😂', '😮', '😢', '😡', '🎉', '🔥', '👀', '💯', '✅', '❌', '⭐', '💬', '🙏', '👏'];

// Initialize
document.addEventListener('DOMContentLoaded', init);

async function init() {
    await loadUser();
    await loadServers();
    await loadRelationships();
    setupSocket();
    setupEventListeners();
    setupEmojiPicker();
    showHome();
}

// Load current user
async function loadUser() {
    const result = await PlexiAPI.getMe();
    if (result.error) {
        window.location.href = '/login';
        return;
    }
    state.user = result;
    updateUserPanel();
}

// Update user panel
function updateUserPanel() {
    if (!state.user) return;
    elements.usernameDisplay.textContent = state.user.username;
    elements.userAvatar.style.background = getAvatarColor(state.user.id);
    if (state.user.avatar_url) {
        elements.userAvatar.style.backgroundImage = `url(${state.user.avatar_url})`;
        elements.userAvatar.style.backgroundSize = 'cover';
    }
}

// Load servers
async function loadServers() {
    const result = await PlexiAPI.getServers();
    if (Array.isArray(result)) {
        state.servers = result;
        renderServers();
    }
}

// Render servers
function renderServers() {
    const divider = elements.serverList.querySelector('.server-divider');
    // Remove existing server items (except home and divider)
    elements.serverList.querySelectorAll('.server-item:not(.home)').forEach(el => {
        if (el !== divider) el.remove();
    });
    
    state.servers.forEach(server => {
        const item = document.createElement('div');
        item.className = 'server-item';
        item.dataset.server = server.id;
        item.title = server.name;
        
        if (server.icon_url) {
            item.style.backgroundImage = `url(${server.icon_url})`;
            item.style.backgroundSize = 'cover';
        } else {
            item.textContent = server.name.charAt(0).toUpperCase();
        }
        
        item.addEventListener('click', () => selectServer(server.id));
        item.addEventListener('contextmenu', (e) => showServerContextMenu(e, server));
        
        elements.serverList.insertBefore(item, divider.nextSibling);
    });
}

// Load relationships
async function loadRelationships() {
    const result = await PlexiAPI.getRelationships();
    if (Array.isArray(result)) {
        state.relationships = result;
    }
}

// Setup WebSocket
function setupSocket() {
    state.socket = io();
    
    state.socket.on('connect', () => {
        console.log('Connected to gateway');
    });
    
    state.socket.on('ready', (data) => {
        console.log('Gateway ready', data);
    });
    
    state.socket.on('message_create', (data) => {
        if (state.currentChannel && data.channel_id === state.currentChannel.id) {
            addMessage(data);
        }
    });
    
    state.socket.on('message_update', (data) => {
        updateMessage(data);
    });
    
    state.socket.on('message_delete', (data) => {
        removeMessage(data.id);
    });
    
    state.socket.on('message_reaction_add', (data) => {
        updateMessageReactions(data.message_id);
    });
    
    state.socket.on('message_reaction_remove', (data) => {
        updateMessageReactions(data.message_id);
    });
    
    state.socket.on('presence_update', (data) => {
        updateMemberPresence(data);
    });
    
    state.socket.on('guild_update', (data) => {
        loadServers();
    });
    
    state.socket.on('channel_create', () => {
        if (state.currentServer) loadChannels(state.currentServer.id);
    });
    
    state.socket.on('channel_update', () => {
        if (state.currentServer) loadChannels(state.currentServer.id);
    });
    
    state.socket.on('channel_delete', () => {
        if (state.currentServer) loadChannels(state.currentServer.id);
    });
}


// Setup event listeners
function setupEventListeners() {
    // Add server button
    document.getElementById('add-server-btn').addEventListener('click', showCreateServerModal);
    
    // Settings button
    document.getElementById('settings-btn').addEventListener('click', () => {
        window.location.href = '/settings';
    });
    
    // Message form
    elements.messageForm.addEventListener('submit', handleSendMessage);
    
    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.target.closest('.modal').classList.add('hidden');
        });
    });
    
    // Modal overlays
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', () => {
            overlay.closest('.modal').classList.add('hidden');
        });
    });
    
    // Create server form
    document.getElementById('create-server-form').addEventListener('submit', handleCreateServer);
    
    // Home button
    document.querySelector('.server-item.home').addEventListener('click', showHome);
    
    // Click outside to close context menu
    document.addEventListener('click', () => {
        elements.contextMenu.classList.add('hidden');
        elements.emojiPicker.classList.add('hidden');
    });
    
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
            elements.contextMenu.classList.add('hidden');
            elements.emojiPicker.classList.add('hidden');
        }
    });
}

// Setup emoji picker
function setupEmojiPicker() {
    commonEmojis.forEach(emoji => {
        const item = document.createElement('div');
        item.className = 'emoji-item';
        item.textContent = emoji;
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            if (state.emojiTarget) {
                handleAddReaction(state.emojiTarget.channelId, state.emojiTarget.messageId, emoji);
            }
            elements.emojiPicker.classList.add('hidden');
        });
        elements.emojiGrid.appendChild(item);
    });
}

// Show home (DMs)
function showHome() {
    state.currentServer = null;
    state.currentChannel = null;
    
    document.querySelectorAll('.server-item').forEach(el => el.classList.remove('active'));
    document.querySelector('.server-item.home').classList.add('active');
    
    elements.channelHeader.innerHTML = '<h2>Direct Messages</h2>';
    elements.contentTitle.textContent = 'Friends';
    elements.membersSidebar.classList.add('hidden');
    
    renderFriendsList();
    showWelcome();
}

// Render friends list
function renderFriendsList() {
    elements.channelList.innerHTML = '';
    
    const friends = state.relationships.filter(r => r.status === 'friend');
    const pending = state.relationships.filter(r => r.status === 'pending_incoming');
    
    if (pending.length > 0) {
        const header = document.createElement('div');
        header.className = 'channel-category';
        header.textContent = `Pending — ${pending.length}`;
        elements.channelList.appendChild(header);
        
        pending.forEach(rel => {
            const item = createFriendItem(rel, true);
            elements.channelList.appendChild(item);
        });
    }
    
    if (friends.length > 0) {
        const header = document.createElement('div');
        header.className = 'channel-category';
        header.textContent = `Friends — ${friends.length}`;
        elements.channelList.appendChild(header);
        
        friends.forEach(rel => {
            const item = createFriendItem(rel, false);
            elements.channelList.appendChild(item);
        });
    }
}

// Create friend item
function createFriendItem(relationship, isPending) {
    const item = document.createElement('div');
    item.className = 'channel-item';
    item.innerHTML = `
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
        <span>User ${relationship.user_id.slice(-4)}</span>
    `;
    
    if (isPending) {
        item.addEventListener('click', () => showPendingActions(relationship));
    }
    
    item.addEventListener('contextmenu', (e) => showFriendContextMenu(e, relationship));
    return item;
}

// Select server
async function selectServer(serverId) {
    const server = state.servers.find(s => s.id === serverId);
    if (!server) return;
    
    state.currentServer = server;
    state.currentChannel = null;
    
    document.querySelectorAll('.server-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`[data-server="${serverId}"]`).classList.add('active');
    
    elements.channelHeader.innerHTML = `<h2>${escapeHtml(server.name)}</h2>`;
    elements.contentTitle.textContent = server.name;
    
    await loadChannels(serverId);
    showWelcome();
}

// Load channels
async function loadChannels(serverId) {
    const result = await PlexiAPI.getServerChannels(serverId);
    if (Array.isArray(result)) {
        state.channels = result;
        renderChannels();
    }
}

// Render channels
function renderChannels() {
    elements.channelList.innerHTML = '';
    
    const categories = state.channels.filter(c => c.channel_type === 'category');
    const textChannels = state.channels.filter(c => c.channel_type === 'text');
    const voiceChannels = state.channels.filter(c => c.channel_type === 'voice');
    
    // Uncategorized channels
    const uncategorized = textChannels.filter(c => !c.category_id);
    uncategorized.forEach(channel => {
        elements.channelList.appendChild(createChannelItem(channel));
    });
    
    // Categorized channels
    categories.forEach(category => {
        const header = document.createElement('div');
        header.className = 'channel-category';
        header.textContent = category.name;
        elements.channelList.appendChild(header);
        
        const categoryChannels = textChannels.filter(c => c.category_id === category.id);
        categoryChannels.forEach(channel => {
            elements.channelList.appendChild(createChannelItem(channel));
        });
    });
    
    // Voice channels
    if (voiceChannels.length > 0) {
        const header = document.createElement('div');
        header.className = 'channel-category';
        header.textContent = 'Voice Channels';
        elements.channelList.appendChild(header);
        
        voiceChannels.forEach(channel => {
            elements.channelList.appendChild(createChannelItem(channel, true));
        });
    }
}

// Create channel item
function createChannelItem(channel, isVoice = false) {
    const item = document.createElement('div');
    item.className = 'channel-item';
    item.dataset.channel = channel.id;
    
    const icon = isVoice 
        ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>';
    
    item.innerHTML = `${icon}<span>${escapeHtml(channel.name)}</span>`;
    
    if (!isVoice) {
        item.addEventListener('click', () => selectChannel(channel.id));
    }
    
    item.addEventListener('contextmenu', (e) => showChannelContextMenu(e, channel));
    return item;
}


// Select channel
async function selectChannel(channelId) {
    const channel = state.channels.find(c => c.id === channelId);
    if (!channel) return;
    
    state.currentChannel = channel;
    
    document.querySelectorAll('.channel-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`[data-channel="${channelId}"]`)?.classList.add('active');
    
    elements.contentTitle.textContent = `# ${channel.name}`;
    elements.welcomeScreen.classList.add('hidden');
    elements.messagesList.classList.remove('hidden');
    elements.messageInputContainer.classList.remove('hidden');
    elements.membersSidebar.classList.remove('hidden');
    
    elements.messageInput.placeholder = `Message #${channel.name}`;
    
    await loadMessages(channelId);
}

// Load messages
async function loadMessages(channelId) {
    const result = await PlexiAPI.getMessages(channelId);
    if (Array.isArray(result)) {
        state.messages = result.reverse();
        renderMessages();
        scrollToBottom();
    }
}

// Render messages
function renderMessages() {
    elements.messagesList.innerHTML = '';
    state.messages.forEach(msg => {
        elements.messagesList.appendChild(createMessageElement(msg));
    });
}

// Create message element
function createMessageElement(message) {
    const div = document.createElement('div');
    div.className = 'message';
    div.dataset.messageId = message.id;
    
    const timestamp = new Date(message.created_at * 1000).toLocaleTimeString();
    const edited = message.edited_at ? '<span class="message-edited">(edited)</span>' : '';
    
    div.innerHTML = `
        <div class="message-avatar" style="background: ${getAvatarColor(message.author_id)}"></div>
        <div class="message-content">
            <div class="message-header">
                <span class="message-author">User ${message.author_id.slice(-4)}</span>
                <span class="message-timestamp">${timestamp}</span>
            </div>
            <div class="message-text">${escapeHtml(message.content || '')}${edited}</div>
            <div class="message-reactions" id="reactions-${message.id}"></div>
        </div>
        <div class="message-actions">
            <button class="icon-btn" title="Add Reaction" onclick="showEmojiPicker(event, '${state.currentChannel.id}', '${message.id}')">
                <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z"/></svg>
            </button>
            ${message.author_id === state.user?.id ? `
                <button class="icon-btn" title="Edit" onclick="editMessage('${message.id}')">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
                </button>
                <button class="icon-btn" title="Delete" onclick="deleteMessage('${state.currentChannel.id}', '${message.id}')">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </button>
            ` : ''}
        </div>
    `;
    
    // Load reactions
    loadMessageReactions(message.id);
    
    div.addEventListener('contextmenu', (e) => showMessageContextMenu(e, message));
    return div;
}

// Load message reactions
async function loadMessageReactions(messageId) {
    if (!state.currentChannel) return;
    const result = await PlexiAPI.getReactions(state.currentChannel.id, messageId);
    if (Array.isArray(result)) {
        renderReactions(messageId, result);
    }
}

// Render reactions
function renderReactions(messageId, reactions) {
    const container = document.getElementById(`reactions-${messageId}`);
    if (!container) return;
    
    container.innerHTML = '';
    reactions.forEach(reaction => {
        const div = document.createElement('div');
        div.className = `reaction${reaction.me ? ' me' : ''}`;
        div.innerHTML = `<span>${reaction.emoji}</span><span class="reaction-count">${reaction.count}</span>`;
        div.addEventListener('click', () => {
            if (reaction.me) {
                handleRemoveReaction(state.currentChannel.id, messageId, reaction.emoji);
            } else {
                handleAddReaction(state.currentChannel.id, messageId, reaction.emoji);
            }
        });
        container.appendChild(div);
    });
}

// Update message reactions
async function updateMessageReactions(messageId) {
    await loadMessageReactions(messageId);
}

// Add message to list
function addMessage(message) {
    state.messages.push(message);
    elements.messagesList.appendChild(createMessageElement(message));
    scrollToBottom();
}

// Update message
function updateMessage(data) {
    const msgEl = document.querySelector(`[data-message-id="${data.id}"]`);
    if (msgEl) {
        const textEl = msgEl.querySelector('.message-text');
        if (textEl) {
            textEl.innerHTML = escapeHtml(data.content) + '<span class="message-edited">(edited)</span>';
        }
    }
}

// Remove message
function removeMessage(messageId) {
    const msgEl = document.querySelector(`[data-message-id="${messageId}"]`);
    if (msgEl) msgEl.remove();
    state.messages = state.messages.filter(m => m.id !== messageId);
}

// Handle send message
async function handleSendMessage(e) {
    e.preventDefault();
    if (!state.currentChannel) return;
    
    const content = elements.messageInput.value.trim();
    if (!content) return;
    
    elements.messageInput.value = '';
    
    const result = await PlexiAPI.sendMessage(state.currentChannel.id, content);
    if (result.error) {
        showToast(result.error.message, 'error');
    }
}

// Edit message
async function editMessage(messageId) {
    const message = state.messages.find(m => m.id === messageId);
    if (!message) return;
    
    const newContent = prompt('Edit message:', message.content);
    if (newContent === null || newContent === message.content) return;
    
    const result = await PlexiAPI.editMessage(state.currentChannel.id, messageId, newContent);
    if (result.error) {
        showToast(result.error.message, 'error');
    }
}

// Delete message
async function deleteMessage(channelId, messageId) {
    if (!confirm('Delete this message?')) return;
    
    const result = await PlexiAPI.deleteMessage(channelId, messageId);
    if (result.error) {
        showToast(result.error.message, 'error');
    }
}

// Handle add reaction
async function handleAddReaction(channelId, messageId, emoji) {
    const result = await PlexiAPI.addReaction(channelId, messageId, emoji);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadMessageReactions(messageId);
    }
}

// Handle remove reaction
async function handleRemoveReaction(channelId, messageId, emoji) {
    const result = await PlexiAPI.removeReaction(channelId, messageId, emoji);
    if (!result.error) {
        await loadMessageReactions(messageId);
    }
}

// Show emoji picker
function showEmojiPicker(e, channelId, messageId) {
    e.stopPropagation();
    state.emojiTarget = { channelId, messageId };
    
    const rect = e.target.getBoundingClientRect();
    elements.emojiPicker.style.left = `${rect.left}px`;
    elements.emojiPicker.style.top = `${rect.bottom + 8}px`;
    elements.emojiPicker.classList.remove('hidden');
}


// Show welcome screen
function showWelcome() {
    elements.welcomeScreen.classList.remove('hidden');
    elements.messagesList.classList.add('hidden');
    elements.messageInputContainer.classList.add('hidden');
}

// Scroll to bottom
function scrollToBottom() {
    elements.messagesContainer.scrollTop = elements.messagesContainer.scrollHeight;
}

// Show create server modal
function showCreateServerModal() {
    document.getElementById('create-server-modal').classList.remove('hidden');
    document.getElementById('server-name').focus();
}

// Handle create server
async function handleCreateServer(e) {
    e.preventDefault();
    
    const name = document.getElementById('server-name').value.trim();
    const description = document.getElementById('server-description').value.trim();
    
    if (!name) return;
    
    const result = await PlexiAPI.createServer(name, description || null);
    
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        document.getElementById('create-server-modal').classList.add('hidden');
        document.getElementById('create-server-form').reset();
        await loadServers();
        selectServer(result.id);
        showToast('Server created!', 'success');
    }
}

// Context Menus
function showContextMenu(e, items) {
    e.preventDefault();
    e.stopPropagation();
    
    const menu = elements.contextMenu;
    const itemsContainer = menu.querySelector('.context-menu-items');
    itemsContainer.innerHTML = '';
    
    items.forEach(item => {
        if (item.divider) {
            const div = document.createElement('div');
            div.className = 'nav-divider';
            itemsContainer.appendChild(div);
        } else {
            const div = document.createElement('div');
            div.className = `context-menu-item${item.danger ? ' danger' : ''}`;
            div.textContent = item.label;
            div.addEventListener('click', () => {
                menu.classList.add('hidden');
                item.action();
            });
            itemsContainer.appendChild(div);
        }
    });
    
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;
    menu.classList.remove('hidden');
}

function showServerContextMenu(e, server) {
    const items = [
        { label: 'Server Settings', action: () => showServerSettings(server) },
        { label: 'Create Channel', action: () => createChannel(server.id) },
        { divider: true },
        { label: 'Leave Server', action: () => leaveServer(server.id), danger: true }
    ];
    
    if (server.owner_id === state.user?.id) {
        items.push({ label: 'Delete Server', action: () => deleteServer(server.id), danger: true });
    }
    
    showContextMenu(e, items);
}

function showChannelContextMenu(e, channel) {
    const items = [
        { label: 'Edit Channel', action: () => editChannel(channel) },
        { divider: true },
        { label: 'Delete Channel', action: () => deleteChannel(channel.id), danger: true }
    ];
    showContextMenu(e, items);
}

function showMessageContextMenu(e, message) {
    const items = [
        { label: 'Add Reaction', action: () => showEmojiPicker(e, state.currentChannel.id, message.id) },
        { label: 'Reply', action: () => replyToMessage(message) },
        { label: 'Copy Text', action: () => navigator.clipboard.writeText(message.content) }
    ];
    
    if (message.author_id === state.user?.id) {
        items.push({ divider: true });
        items.push({ label: 'Edit', action: () => editMessage(message.id) });
        items.push({ label: 'Delete', action: () => deleteMessage(state.currentChannel.id, message.id), danger: true });
    }
    
    showContextMenu(e, items);
}

function showFriendContextMenu(e, relationship) {
    const items = [];
    
    if (relationship.status === 'friend') {
        items.push({ label: 'Remove Friend', action: () => removeFriend(relationship.user_id), danger: true });
    } else if (relationship.status === 'pending_incoming') {
        items.push({ label: 'Accept', action: () => acceptFriendRequest(relationship.user_id) });
        items.push({ label: 'Decline', action: () => declineFriendRequest(relationship.user_id), danger: true });
    }
    
    items.push({ divider: true });
    items.push({ label: 'Block', action: () => blockUser(relationship.user_id), danger: true });
    
    showContextMenu(e, items);
}

// Server actions
async function showServerSettings(server) {
    // TODO: Implement server settings modal
    showToast('Server settings coming soon!', 'warning');
}

async function createChannel(serverId) {
    const name = prompt('Channel name:');
    if (!name) return;
    
    // Note: This would need a create channel endpoint
    showToast('Channel creation coming soon!', 'warning');
}

async function leaveServer(serverId) {
    if (!confirm('Leave this server?')) return;
    // Note: This would need a leave server endpoint
    showToast('Leave server coming soon!', 'warning');
}

async function deleteServer(serverId) {
    if (!confirm('Are you sure you want to delete this server? This cannot be undone.')) return;
    
    const result = await PlexiAPI.deleteServer(serverId);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadServers();
        showHome();
        showToast('Server deleted', 'success');
    }
}

// Channel actions
async function editChannel(channel) {
    const name = prompt('Channel name:', channel.name);
    if (!name || name === channel.name) return;
    
    const result = await PlexiAPI.updateChannel(channel.id, { name });
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadChannels(state.currentServer.id);
        showToast('Channel updated', 'success');
    }
}

async function deleteChannel(channelId) {
    if (!confirm('Delete this channel?')) return;
    
    const result = await PlexiAPI.deleteChannel(channelId);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadChannels(state.currentServer.id);
        showWelcome();
        showToast('Channel deleted', 'success');
    }
}

// Friend actions
async function acceptFriendRequest(userId) {
    const result = await PlexiAPI.acceptFriendRequest(userId);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadRelationships();
        renderFriendsList();
        showToast('Friend request accepted!', 'success');
    }
}

async function declineFriendRequest(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (!result.error) {
        await loadRelationships();
        renderFriendsList();
    }
}

async function removeFriend(userId) {
    if (!confirm('Remove this friend?')) return;
    
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadRelationships();
        renderFriendsList();
        showToast('Friend removed', 'success');
    }
}

async function blockUser(userId) {
    if (!confirm('Block this user?')) return;
    
    const result = await PlexiAPI.blockUser(userId);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        await loadRelationships();
        renderFriendsList();
        showToast('User blocked', 'success');
    }
}

function showPendingActions(relationship) {
    // Show accept/decline options
    const accept = confirm('Accept this friend request?');
    if (accept) {
        acceptFriendRequest(relationship.user_id);
    }
}

function replyToMessage(message) {
    elements.messageInput.focus();
    elements.messageInput.placeholder = `Replying to ${message.author_id.slice(-4)}...`;
    // Note: Would need to track reply_to_id for actual implementation
}

// Update member presence
function updateMemberPresence(data) {
    // Update presence in members list if visible
    const memberEl = document.querySelector(`[data-member="${data.user_id}"]`);
    if (memberEl) {
        const statusEl = memberEl.querySelector('.member-status');
        if (statusEl) {
            statusEl.className = `member-status ${data.status}`;
        }
    }
}

// Utility functions
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function getAvatarColor(id) {
    const colors = ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6'];
    const index = parseInt(id.slice(-2), 16) % colors.length;
    return colors[index];
}

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    elements.toastContainer.appendChild(toast);
    
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Make functions globally available
window.showEmojiPicker = showEmojiPicker;
window.editMessage = editMessage;
window.deleteMessage = deleteMessage;

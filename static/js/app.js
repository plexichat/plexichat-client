/**
 * PlexiChat Web Client - Main Application
 * Orchestrates all modules and handles initialization
 */

document.addEventListener('DOMContentLoaded', init);

async function init() {
    loadSavedTheme();
    
    try {
        await initDB();
    } catch (err) {
        console.warn('IndexedDB not available, caching disabled:', err);
    }
    
    const user = await loadCurrentUser();
    if (!user) {
        window.location.href = '/login';
        return;
    }
    
    // Load cloud settings after user is authenticated
    if (typeof loadCloudSettings === 'function') {
        loadCloudSettings();
    }
    
    setupModalCloseHandlers();
    ContextMenu.init();
    EmojiPicker.init();
    setupMobileMenu();
    
    setupEventListeners();
    
    await loadServers();
    await loadRelationships();
    
    selectServer('home');
    
    WebSocketManager.connect();
}

async function loadCurrentUser() {
    // Always verify with server first - don't trust cached data for auth
    const result = await PlexiAPI.getMe();
    
    if (result.error) {
        // Auth failed - clear any cached data and redirect to login
        console.warn('Auth check failed:', result.error.message);
        try {
            await clearCachedUser('current');
        } catch (e) {}
        
        // Clear Flask session too
        try {
            await fetch('/session/logout', { method: 'POST' });
        } catch (e) {}
        
        return null;
    }
    
    AppState.currentUser = result;
    updateUserPanel();
    
    // Update cache
    try {
        await cacheUser({ ...result, id: 'current' });
    } catch (e) {}
    
    return result;
}

async function updateUserPanel() {
    if (!AppState.currentUser) return;
    
    const avatar = document.getElementById('user-avatar');
    const username = document.getElementById('username-display');
    const status = document.getElementById('status-display');
    
    if (avatar) renderAvatar(avatar, AppState.currentUser);
    if (username) username.textContent = AppState.currentUser.username;
    
    // Fetch and display actual presence
    if (status) {
        try {
            const presence = await PlexiAPI.getPresence(AppState.currentUser.id);
            if (presence && !presence.error) {
                const statusText = formatUserStatus(presence.status);
                status.textContent = presence.custom_status || statusText;
            } else {
                // Set status to online if not set
                await PlexiAPI.updatePresence('online');
                status.textContent = 'Online';
            }
        } catch (e) {
            status.textContent = 'Online';
        }
    }
}

function formatUserStatus(status) {
    switch (status) {
        case 'online': return 'Online';
        case 'idle': return 'Away';
        case 'dnd': return 'Busy';
        case 'invisible': return 'Invisible';
        default: return 'Offline';
    }
}

function setupEventListeners() {
    document.getElementById('add-server-btn')?.addEventListener('click', () => {
        openModal('add-server-modal');
    });
    
    document.getElementById('create-server-option')?.addEventListener('click', () => {
        closeModal('add-server-modal');
        openModal('create-server-modal');
    });
    
    document.getElementById('join-server-option')?.addEventListener('click', () => {
        closeModal('add-server-modal');
        openModal('join-server-modal');
    });
    
    document.getElementById('create-server-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('server-name').value.trim();
        const description = document.getElementById('server-description').value.trim();
        const error = document.getElementById('create-server-error');
        
        if (!name) {
            error.textContent = 'Server name is required';
            return;
        }
        
        const result = await createServer(name, description || null);
        if (result) {
            closeModal('create-server-modal');
        }
    });
    
    document.getElementById('join-server-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = document.getElementById('invite-code').value.trim();
        const error = document.getElementById('join-server-error');
        
        if (!code) {
            error.textContent = 'Invite code is required';
            return;
        }
        
        const result = await joinServer(code);
        if (result) {
            closeModal('join-server-modal');
        }
    });
    
    document.getElementById('create-channel-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        const name = document.getElementById('channel-name').value.trim();
        const type = document.getElementById('channel-type').value;
        const topic = document.getElementById('channel-topic').value.trim();
        const error = document.getElementById('create-channel-error');
        const editId = form.dataset.editId;
        
        if (!name) {
            error.textContent = 'Channel name is required';
            return;
        }
        
        if (!AppState.currentServer) {
            error.textContent = 'No server selected';
            return;
        }
        
        let result;
        if (editId) {
            result = await updateChannel(editId, { name, topic: topic || null });
            delete form.dataset.editId;
        } else {
            result = await createChannel(AppState.currentServer.id, name, type, topic || null);
        }
        
        if (result) {
            closeModal('create-channel-modal');
            document.querySelector('#create-channel-modal h2').textContent = 'Create Channel';
        }
    });
    
    document.getElementById('add-friend-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const identifier = document.getElementById('friend-identifier').value.trim();
        const message = document.getElementById('friend-message').value.trim();
        const error = document.getElementById('add-friend-error');
        
        if (!identifier) {
            error.textContent = 'User ID is required';
            return;
        }
        
        await sendFriendRequest(identifier, message || null);
        closeModal('add-friend-modal');
    });
    
    const messageForm = document.getElementById('message-form');
    const messageInput = document.getElementById('message-input');
    
    messageForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const content = messageInput.value.trim();
        
        if (!content) return;
        
        const editId = messageInput.dataset.editId;
        
        if (editId) {
            await editMessage(editId, content);
            delete messageInput.dataset.editId;
        } else {
            await sendMessage(content, AppState.replyingTo?.id || null);
        }
        
        messageInput.value = '';
    });
    
    messageInput?.addEventListener('input', () => {
        sendTypingIndicator();
    });
    
    messageInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (AppState.editingMessage) {
                AppState.editingMessage = null;
                delete messageInput.dataset.editId;
                messageInput.value = '';
            }
            if (AppState.replyingTo) {
                clearReplyTo();
            }
        }
    });
    
    document.getElementById('copy-invite-btn')?.addEventListener('click', () => {
        const input = document.getElementById('invite-link');
        if (input) {
            navigator.clipboard.writeText(input.value);
            showToast('Invite link copied!', 'success');
        }
    });
    
    document.getElementById('generate-new-invite-btn')?.addEventListener('click', () => {
        if (AppState.currentServer) {
            createServerInvite(AppState.currentServer.id);
        }
    });
    
    document.getElementById('settings-btn')?.addEventListener('click', () => {
        window.location.href = '/settings';
    });
    
    document.querySelector('.server-item.home')?.addEventListener('click', () => {
        selectServer('home');
    });
    
    document.getElementById('add-dm-btn')?.addEventListener('click', () => {
        openModal('add-friend-modal');
    });
    
    // File attachment button
    const attachBtn = document.getElementById('attach-btn');
    if (attachBtn) {
        let fileInput = document.getElementById('file-input');
        if (!fileInput) {
            fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.id = 'file-input';
            fileInput.style.display = 'none';
            fileInput.accept = 'image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip';
            document.body.appendChild(fileInput);
            
            fileInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                
                if (!AppState.currentChannel) {
                    showToast('Select a channel first', 'error');
                    return;
                }
                
                if (file.size > 10 * 1024 * 1024) {
                    showToast('File must be less than 10MB', 'error');
                    return;
                }
                
                showToast(`Uploading ${file.name}...`, 'info');
                const result = await PlexiAPI.uploadAttachment(AppState.currentChannel.id, file);
                if (result.error) {
                    showToast('Failed to upload: ' + result.error.message, 'error');
                } else {
                    showToast('File uploaded!', 'success');
                    if (result.url) {
                        await sendMessage(`[Attachment: ${file.name}](${result.url})`);
                    }
                }
                fileInput.value = '';
            });
        }
        
        attachBtn.addEventListener('click', () => {
            fileInput.click();
        });
    }
    
    window.addEventListener('beforeunload', () => {
        WebSocketManager.disconnect();
    });
    
    // Handle browser back/forward navigation
    window.addEventListener('popstate', (e) => {
        if (e.state?.server) {
            selectServer(e.state.server);
            if (e.state.channel) {
                selectChannel(e.state.channel);
            }
        }
    });
}

function setupMobileMenu() {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const serverSidebar = document.querySelector('.server-sidebar');
    const channelSidebar = document.querySelector('.channel-sidebar');
    const membersSidebar = document.getElementById('members-sidebar');
    
    // Create mobile overlay
    let overlay = document.querySelector('.mobile-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'mobile-overlay';
        document.body.appendChild(overlay);
    }
    
    menuBtn?.addEventListener('click', () => {
        serverSidebar?.classList.toggle('visible');
        channelSidebar?.classList.toggle('visible');
        overlay.classList.toggle('visible');
    });
    
    overlay.addEventListener('click', () => {
        serverSidebar?.classList.remove('visible');
        channelSidebar?.classList.remove('visible');
        membersSidebar?.classList.remove('visible');
        overlay.classList.remove('visible');
    });
}

window.updateUserPanel = updateUserPanel;

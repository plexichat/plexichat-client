/**
 * PlexiChat Server Management
 */

async function loadServers() {
    const cached = await getCachedServers();
    if (cached.length > 0) {
        AppState.servers = cached;
        renderServerList();
    }
    
    const result = await PlexiAPI.getServers();
    if (result.error) {
        if (cached.length === 0) showToast('Failed to load servers', 'error');
        return;
    }
    
    AppState.servers = Array.isArray(result) ? result : [];
    await cacheServers(AppState.servers);
    renderServerList();
}

function renderServerList() {
    const list = document.getElementById('server-list');
    if (!list) return;
    
    const divider = list.querySelector('.server-divider');
    
    list.querySelectorAll('.server-item:not(.home):not(.add-server)').forEach(el => el.remove());
    list.querySelectorAll('.server-divider:not(:first-of-type)').forEach(el => el.remove());
    
    AppState.servers.forEach(server => {
        const item = document.createElement('div');
        item.className = 'server-item';
        item.dataset.serverId = server.id;
        item.title = server.name;
        
        if (server.icon_url) {
            item.style.backgroundImage = `url(${server.icon_url})`;
            item.style.backgroundSize = 'cover';
            item.style.backgroundPosition = 'center';
        } else {
            item.textContent = server.name.charAt(0).toUpperCase();
        }
        
        item.addEventListener('click', () => selectServer(server.id));
        item.addEventListener('contextmenu', (e) => showServerContextMenu(e, server));
        
        if (divider) {
            divider.after(item);
        } else {
            list.appendChild(item);
        }
    });
    
    if (AppState.currentServer) {
        const active = list.querySelector(`[data-server-id="${AppState.currentServer.id}"]`);
        if (active) active.classList.add('active');
    }
}

async function selectServer(serverId) {
    document.querySelectorAll('.server-item').forEach(el => el.classList.remove('active'));
    
    if (serverId === 'home') {
        AppState.currentServer = null;
        AppState.currentChannel = null;
        document.querySelector('.server-item.home')?.classList.add('active');
        document.getElementById('channel-header').querySelector('h2').textContent = 'Direct Messages';
        document.getElementById('members-sidebar')?.classList.add('hidden');
        // Update URL
        history.pushState({ server: 'home' }, '', '/app');
        await loadFriendsList();
        return;
    }
    
    const server = AppState.servers.find(s => s.id === serverId);
    if (!server) return;
    
    AppState.currentServer = server;
    document.querySelector(`[data-server-id="${serverId}"]`)?.classList.add('active');
    
    const header = document.getElementById('channel-header');
    header.querySelector('h2').textContent = server.name;
    
    document.getElementById('members-sidebar')?.classList.remove('hidden');
    
    // Update URL
    history.pushState({ server: serverId }, '', `/app/servers/${serverId}`);
    
    await loadChannels(serverId);
    await loadMembers(serverId);
}

async function loadChannels(serverId) {
    const cached = await getCachedChannels(serverId);
    if (cached.length > 0) {
        AppState.channels[serverId] = cached;
        renderChannelList(serverId);
    }
    
    const result = await PlexiAPI.getServerChannels(serverId);
    if (result.error) {
        showToast('Failed to load channels: ' + result.error.message, 'error');
        return;
    }
    
    AppState.channels[serverId] = Array.isArray(result) ? result : [];
    await cacheChannels(serverId, AppState.channels[serverId]);
    renderChannelList(serverId);
    
    if (AppState.channels[serverId].length > 0 && !AppState.currentChannel) {
        const textChannel = AppState.channels[serverId].find(c => c.channel_type === 'text');
        if (textChannel) selectChannel(textChannel.id);
    }
}

function renderChannelList(serverId) {
    const list = document.getElementById('channel-list');
    if (!list) return;
    
    const channels = AppState.channels[serverId] || [];
    const categories = channels.filter(c => c.channel_type === 'category');
    const uncategorized = channels.filter(c => !c.category_id && c.channel_type !== 'category');
    
    list.innerHTML = '';
    
    const addChannelBtn = document.createElement('div');
    addChannelBtn.className = 'channel-category';
    addChannelBtn.innerHTML = `
        <span>Text Channels</span>
        <button class="add-channel-btn" title="Create Channel">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
        </button>
    `;
    addChannelBtn.querySelector('.add-channel-btn').addEventListener('click', () => openModal('create-channel-modal'));
    list.appendChild(addChannelBtn);
    
    uncategorized.forEach(channel => {
        list.appendChild(createChannelItem(channel));
    });
    
    categories.forEach(category => {
        const catEl = document.createElement('div');
        catEl.className = 'channel-category';
        catEl.innerHTML = `<span>${escapeHtml(category.name)}</span>`;
        list.appendChild(catEl);
        
        channels.filter(c => c.category_id === category.id).forEach(channel => {
            list.appendChild(createChannelItem(channel));
        });
    });
}

function createChannelItem(channel) {
    const item = document.createElement('div');
    item.className = 'channel-item';
    item.dataset.channelId = channel.id;
    
    const isVoice = channel.channel_type === 'voice' || channel.channel_type === 'stage';
    const icon = isVoice 
        ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5.41 21L6.12 17H2.12L2.47 15H6.47L7.53 9H3.53L3.88 7H7.88L8.59 3H10.59L9.88 7H15.88L16.59 3H18.59L17.88 7H21.88L21.53 9H17.53L16.47 15H20.47L20.12 17H16.12L15.41 21H13.41L14.12 17H8.12L7.41 21H5.41ZM9.47 9L8.47 15H14.47L15.47 9H9.47Z"/></svg>';
    
    item.innerHTML = `${icon}<span>${escapeHtml(channel.name)}</span>`;
    
    if (AppState.currentChannel?.id === channel.id) {
        item.classList.add('active');
    }
    
    // Voice channels have different behavior
    if (isVoice) {
        item.classList.add('voice-channel');
        item.addEventListener('click', () => {
            // Voice channels require WebRTC which needs additional setup
            showToast('Voice chat requires microphone permissions. Click again to join.', 'info');
            // TODO: Implement voice channel join with WebRTC signaling
        });
    } else {
        item.addEventListener('click', () => selectChannel(channel.id));
    }
    
    item.addEventListener('contextmenu', (e) => showChannelContextMenu(e, channel));
    
    return item;
}

async function selectChannel(channelId) {
    document.querySelectorAll('.channel-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`[data-channel-id="${channelId}"]`)?.classList.add('active');
    
    const serverId = AppState.currentServer?.id;
    const channel = serverId ? AppState.channels[serverId]?.find(c => c.id === channelId) : null;
    
    if (!channel) {
        const result = await PlexiAPI.getChannel(channelId);
        if (result.error) {
            showToast('Failed to load channel', 'error');
            return;
        }
        AppState.currentChannel = result;
    } else {
        AppState.currentChannel = channel;
    }
    
    document.getElementById('content-title').textContent = '#' + AppState.currentChannel.name;
    document.getElementById('welcome-screen')?.classList.add('hidden');
    document.getElementById('messages-list')?.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.remove('hidden');
    
    // Update URL
    if (serverId) {
        history.pushState({ server: serverId, channel: channelId }, '', `/app/servers/${serverId}/channels/${channelId}`);
    }
    
    await loadMessages(channelId);
}

function showServerContextMenu(e, server) {
    e.preventDefault();
    const isOwner = server.owner_id === AppState.currentUser?.id;
    
    const items = [
        { label: 'Invite People', action: 'invite', handler: () => createServerInvite(server.id) },
        { separator: true },
        { label: 'Server Settings', action: 'settings', handler: () => openServerSettings(server) },
        { label: 'Create Channel', action: 'create-channel', handler: () => openModal('create-channel-modal') }
    ];
    
    if (isOwner) {
        items.push({ separator: true });
        items.push({ label: 'Delete Server', action: 'delete', danger: true, handler: () => deleteServer(server.id) });
    } else {
        items.push({ separator: true });
        items.push({ label: 'Leave Server', action: 'leave', danger: true, handler: () => leaveServer(server.id) });
    }
    
    ContextMenu.show(e.clientX, e.clientY, items);
}

async function createServer(name, description) {
    const result = await PlexiAPI.createServer(name, description);
    if (result.error) {
        showToast('Failed to create server: ' + result.error.message, 'error');
        return null;
    }
    
    showToast('Server created!', 'success');
    await loadServers();
    selectServer(result.id);
    return result;
}

async function deleteServer(serverId) {
    const server = AppState.servers.find(s => s.id === serverId);
    if (!server) return;
    
    const serverName = prompt(`To delete "${server.name}", type the server name to confirm:`);
    if (!serverName) return;
    
    if (serverName !== server.name) {
        showToast('Server name does not match. Deletion cancelled.', 'error');
        return;
    }
    
    const result = await PlexiAPI.deleteServer(serverId);
    if (result.error) {
        showToast('Failed to delete server: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Server deleted', 'success');
    AppState.currentServer = null;
    AppState.currentChannel = null;
    await loadServers();
    selectServer('home');
}

async function leaveServer(serverId) {
    if (!confirm('Are you sure you want to leave this server?')) return;
    
    const result = await PlexiAPI.kickMember(serverId, AppState.currentUser.id);
    if (result.error) {
        showToast('Failed to leave server: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Left server', 'success');
    AppState.currentServer = null;
    AppState.currentChannel = null;
    await loadServers();
    selectServer('home');
}

async function updateServer(serverId, data) {
    const result = await PlexiAPI.updateServer(serverId, data);
    if (result.error) {
        showToast('Failed to update server: ' + result.error.message, 'error');
        return null;
    }
    
    showToast('Server updated', 'success');
    await loadServers();
    return result;
}

async function createServerInvite(serverId) {
    const channels = AppState.channels[serverId] || [];
    const textChannel = channels.find(c => c.channel_type === 'text');
    
    if (!textChannel) {
        showToast('No text channel available for invite', 'error');
        return;
    }
    
    const maxAge = parseInt(document.getElementById('invite-max-age')?.value || '86400');
    const maxUses = parseInt(document.getElementById('invite-max-uses')?.value || '0');
    
    const result = await PlexiAPI.createInvite(textChannel.id, maxAge, maxUses);
    if (result.error) {
        showToast('Failed to create invite: ' + result.error.message, 'error');
        return;
    }
    
    const inviteLink = document.getElementById('invite-link');
    if (inviteLink) {
        inviteLink.value = `${window.location.origin}/invite/${result.code}`;
    }
    
    openModal('create-invite-modal');
}

async function joinServer(inviteCode) {
    const code = inviteCode.replace(/.*\/invite\//, '').trim();
    
    const result = await PlexiAPI.joinServer(code);
    if (result.error) {
        showToast('Failed to join server: ' + result.error.message, 'error');
        return null;
    }
    
    showToast('Joined server!', 'success');
    await loadServers();
    if (result.server_id) selectServer(result.server_id);
    return result;
}

function openServerSettings(server) {
    // Create server settings modal if it doesn't exist
    let modal = document.getElementById('server-settings-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'server-settings-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large">
                <div class="modal-header">
                    <h2>Server Settings</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="server-settings-content">
                    <form id="server-settings-form">
                        <div class="form-group">
                            <label for="edit-server-name">Server Name</label>
                            <input type="text" id="edit-server-name" required minlength="2" maxlength="100">
                        </div>
                        <div class="form-group">
                            <label for="edit-server-description">Description</label>
                            <textarea id="edit-server-description" maxlength="1000"></textarea>
                        </div>
                        <div class="error-message" id="server-settings-error"></div>
                        <div class="modal-actions">
                            <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                            <button type="submit" class="btn btn-primary">Save Changes</button>
                        </div>
                    </form>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Setup event handlers
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.classList.add('hidden'));
        });
        
        modal.querySelector('#server-settings-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const serverId = modal.dataset.serverId;
            const name = document.getElementById('edit-server-name').value.trim();
            const description = document.getElementById('edit-server-description').value.trim();
            const error = document.getElementById('server-settings-error');
            
            if (!name) {
                error.textContent = 'Server name is required';
                return;
            }
            
            const result = await updateServer(serverId, { name, description: description || null });
            if (result) {
                modal.classList.add('hidden');
            }
        });
    }
    
    // Populate form with current values
    modal.dataset.serverId = server.id;
    document.getElementById('edit-server-name').value = server.name;
    document.getElementById('edit-server-description').value = server.description || '';
    document.getElementById('server-settings-error').textContent = '';
    
    modal.classList.remove('hidden');
}

function handleServerCreate(data) {
    if (!AppState.servers.find(s => s.id === data.id)) {
        AppState.servers.push(data);
        renderServerList();
    }
}

function handleServerUpdate(data) {
    const index = AppState.servers.findIndex(s => s.id === data.id);
    if (index !== -1) {
        AppState.servers[index] = { ...AppState.servers[index], ...data };
        renderServerList();
        
        if (AppState.currentServer?.id === data.id) {
            AppState.currentServer = AppState.servers[index];
            document.getElementById('channel-header').querySelector('h2').textContent = data.name;
        }
    }
}

function handleServerDelete(data) {
    AppState.servers = AppState.servers.filter(s => s.id !== data.id);
    renderServerList();
    
    if (AppState.currentServer?.id === data.id) {
        AppState.currentServer = null;
        AppState.currentChannel = null;
        selectServer('home');
    }
}

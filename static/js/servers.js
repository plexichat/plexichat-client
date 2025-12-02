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
            if (typeof VoiceManager !== 'undefined') {
                if (VoiceManager.currentChannelId === channel.id) {
                    VoiceManager.leaveChannel();
                } else {
                    VoiceManager.joinChannel(channel.id);
                }
            } else {
                showToast('Voice module not loaded', 'error');
            }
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
    
    // Store the current invite code
    AppState.currentInviteCode = result.code;
    AppState.currentInviteServerId = serverId;
    
    // Update the invite code display
    const inviteCodeValue = document.getElementById('invite-code-value');
    if (inviteCodeValue) {
        inviteCodeValue.textContent = result.code;
    }
    
    // Update the full link (for those who want it)
    const inviteLink = document.getElementById('invite-link');
    if (inviteLink) {
        inviteLink.value = result.code;
    }
    
    // Setup invite modal tabs
    setupInviteModalTabs(serverId);
    
    // Load friends for the invite friends tab
    loadFriendsForInvite(serverId);
    
    openModal('create-invite-modal');
}

function setupInviteModalTabs(serverId) {
    const tabs = document.querySelectorAll('.invite-tab');
    const tabContents = document.querySelectorAll('.invite-tab-content');
    
    tabs.forEach(tab => {
        // Remove old listeners by cloning
        const newTab = tab.cloneNode(true);
        tab.parentNode.replaceChild(newTab, tab);
        
        newTab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            
            newTab.classList.add('active');
            const tabId = newTab.dataset.tab;
            document.getElementById(`invite-${tabId}-tab`)?.classList.add('active');
            
            if (tabId === 'friends') {
                loadFriendsForInvite(serverId);
            }
        });
    });
    
    // Reset to code tab
    document.querySelector('.invite-tab[data-tab="code"]')?.classList.add('active');
    document.getElementById('invite-code-tab')?.classList.add('active');
    document.querySelector('.invite-tab[data-tab="friends"]')?.classList.remove('active');
    document.getElementById('invite-friends-tab')?.classList.remove('active');
}

async function loadFriendsForInvite(serverId) {
    const list = document.getElementById('friends-invite-list');
    if (!list) return;
    
    list.innerHTML = '<div class="loading">Loading friends...</div>';
    
    // Get friends from relationships
    const friends = AppState.relationships.filter(r => r.status === 'friend');
    
    if (friends.length === 0) {
        list.innerHTML = '<div class="empty-state"><p>No friends to invite. Add some friends first!</p></div>';
        return;
    }
    
    list.innerHTML = '';
    
    friends.forEach(friend => {
        const item = document.createElement('div');
        item.className = 'friend-invite-item';
        item.dataset.userId = friend.user_id;
        
        const displayName = friend.username || 'User ' + String(friend.user_id).slice(-4);
        
        item.innerHTML = `
            <div class="friend-invite-avatar" style="background: ${getAvatarColor(friend.user_id)}"></div>
            <span class="friend-invite-name">${escapeHtml(displayName)}</span>
            <button class="btn btn-primary btn-sm invite-friend-btn">Invite</button>
        `;
        
        if (friend.avatar_url) {
            const avatarEl = item.querySelector('.friend-invite-avatar');
            avatarEl.style.backgroundImage = `url(${friend.avatar_url})`;
            avatarEl.style.backgroundSize = 'cover';
        }
        
        item.querySelector('.invite-friend-btn').addEventListener('click', async (e) => {
            e.stopPropagation();
            await sendInviteToFriend(friend.user_id, displayName, serverId);
            e.target.textContent = 'Sent!';
            e.target.disabled = true;
        });
        
        list.appendChild(item);
    });
}

async function sendInviteToFriend(userId, username, serverId) {
    // Send a DM with the invite code
    const inviteCode = AppState.currentInviteCode;
    if (!inviteCode) {
        showToast('No invite code available', 'error');
        return;
    }
    
    // Create or get DM channel
    const dmResult = await PlexiAPI.createDM(userId);
    if (dmResult.error) {
        showToast('Failed to send invite: ' + dmResult.error.message, 'error');
        return;
    }
    
    // Get server name
    const server = AppState.servers.find(s => s.id === serverId);
    const serverName = server?.name || 'a server';
    
    // Send the invite message
    const message = `Hey! I'm inviting you to join ${serverName}. Use this invite code: **${inviteCode}**`;
    const msgResult = await PlexiAPI.sendMessage(dmResult.id, message);
    
    if (msgResult.error) {
        showToast('Failed to send invite message: ' + msgResult.error.message, 'error');
        return;
    }
    
    showToast(`Invite sent to ${username}!`, 'success');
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
                <div class="settings-tabs">
                    <button class="settings-tab active" data-tab="overview">Overview</button>
                    <button class="settings-tab" data-tab="roles">Roles</button>
                </div>
                <div class="server-settings-content">
                    <div class="settings-panel active" id="panel-overview">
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
                    <div class="settings-panel" id="panel-roles">
                        <div class="roles-header">
                            <h3>Roles</h3>
                            <button class="btn btn-primary btn-sm" id="create-role-btn">Create Role</button>
                        </div>
                        <div class="roles-list" id="roles-list"></div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Setup event handlers
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.classList.add('hidden'));
        });
        
        // Tab switching
        modal.querySelectorAll('.settings-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                modal.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
                modal.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                document.getElementById(`panel-${tab.dataset.tab}`).classList.add('active');
                
                if (tab.dataset.tab === 'roles') {
                    loadServerRoles(modal.dataset.serverId);
                }
            });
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
        
        modal.querySelector('#create-role-btn').addEventListener('click', () => {
            openCreateRoleModal(modal.dataset.serverId);
        });
    }
    
    // Populate form with current values
    modal.dataset.serverId = server.id;
    document.getElementById('edit-server-name').value = server.name;
    document.getElementById('edit-server-description').value = server.description || '';
    document.getElementById('server-settings-error').textContent = '';
    
    // Reset to overview tab
    modal.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
    modal.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
    modal.querySelector('[data-tab="overview"]').classList.add('active');
    document.getElementById('panel-overview').classList.add('active');
    
    modal.classList.remove('hidden');
}

// ==================== Role Management ====================

async function loadServerRoles(serverId) {
    const rolesList = document.getElementById('roles-list');
    if (!rolesList) return;
    
    rolesList.innerHTML = '<div class="loading">Loading roles...</div>';
    
    const result = await PlexiAPI.getRoles(serverId);
    if (result.error) {
        rolesList.innerHTML = '<div class="error">Failed to load roles</div>';
        return;
    }
    
    const roles = Array.isArray(result) ? result : [];
    AppState.roles = AppState.roles || {};
    AppState.roles[serverId] = roles;
    
    renderRolesList(serverId, roles);
}

function renderRolesList(serverId, roles) {
    const rolesList = document.getElementById('roles-list');
    if (!rolesList) return;
    
    if (roles.length === 0) {
        rolesList.innerHTML = '<div class="empty">No roles created yet</div>';
        return;
    }
    
    rolesList.innerHTML = '';
    
    // Sort by position (higher position = higher in list)
    roles.sort((a, b) => (b.position || 0) - (a.position || 0));
    
    roles.forEach(role => {
        const item = document.createElement('div');
        item.className = 'role-item';
        item.dataset.roleId = role.id;
        
        const colorStyle = role.color ? `background-color: ${role.color}` : '';
        const defaultBadge = role.is_default ? '<span class="badge">Default</span>' : '';
        
        item.innerHTML = `
            <div class="role-color" style="${colorStyle}"></div>
            <span class="role-name">${escapeHtml(role.name)}</span>
            ${defaultBadge}
            <div class="role-actions">
                <button class="icon-btn edit-role-btn" title="Edit">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
                </button>
                ${!role.is_default ? `
                <button class="icon-btn delete-role-btn" title="Delete">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                </button>
                ` : ''}
            </div>
        `;
        
        item.querySelector('.edit-role-btn')?.addEventListener('click', () => openEditRoleModal(serverId, role));
        item.querySelector('.delete-role-btn')?.addEventListener('click', () => deleteRole(serverId, role.id, role.name));
        
        rolesList.appendChild(item);
    });
}

function openCreateRoleModal(serverId) {
    let modal = document.getElementById('role-modal');
    if (!modal) {
        modal = createRoleModal();
    }
    
    modal.dataset.serverId = serverId;
    modal.dataset.roleId = '';
    modal.querySelector('.modal-header h2').textContent = 'Create Role';
    
    // Reset form
    document.getElementById('role-name').value = 'New Role';
    document.getElementById('role-color').value = '#99aab5';
    document.getElementById('role-hoist').checked = false;
    document.getElementById('role-mentionable').checked = false;
    document.getElementById('role-error').textContent = '';
    
    modal.classList.remove('hidden');
}

function openEditRoleModal(serverId, role) {
    let modal = document.getElementById('role-modal');
    if (!modal) {
        modal = createRoleModal();
    }
    
    modal.dataset.serverId = serverId;
    modal.dataset.roleId = role.id;
    modal.querySelector('.modal-header h2').textContent = 'Edit Role';
    
    // Populate form
    document.getElementById('role-name').value = role.name;
    document.getElementById('role-color').value = role.color || '#99aab5';
    document.getElementById('role-hoist').checked = role.hoist || false;
    document.getElementById('role-mentionable').checked = role.mentionable || false;
    document.getElementById('role-error').textContent = '';
    
    modal.classList.remove('hidden');
}

function createRoleModal() {
    const modal = document.createElement('div');
    modal.id = 'role-modal';
    modal.className = 'modal hidden';
    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <div class="modal-header">
                <h2>Create Role</h2>
                <button class="close-btn" data-close>&times;</button>
            </div>
            <form id="role-form">
                <div class="form-group">
                    <label for="role-name">Role Name</label>
                    <input type="text" id="role-name" required minlength="1" maxlength="100" value="New Role">
                </div>
                <div class="form-group">
                    <label for="role-color">Color</label>
                    <input type="color" id="role-color" value="#99aab5">
                </div>
                <div class="form-group checkbox-group">
                    <label>
                        <input type="checkbox" id="role-hoist">
                        Display separately in member list
                    </label>
                </div>
                <div class="form-group checkbox-group">
                    <label>
                        <input type="checkbox" id="role-mentionable">
                        Allow anyone to mention this role
                    </label>
                </div>
                <div class="error-message" id="role-error"></div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                    <button type="submit" class="btn btn-primary">Save</button>
                </div>
            </form>
        </div>
    `;
    document.body.appendChild(modal);
    
    modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
    modal.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => modal.classList.add('hidden'));
    });
    
    modal.querySelector('#role-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const serverId = modal.dataset.serverId;
        const roleId = modal.dataset.roleId;
        const error = document.getElementById('role-error');
        
        const data = {
            name: document.getElementById('role-name').value.trim(),
            color: document.getElementById('role-color').value,
            hoist: document.getElementById('role-hoist').checked,
            mentionable: document.getElementById('role-mentionable').checked
        };
        
        if (!data.name) {
            error.textContent = 'Role name is required';
            return;
        }
        
        let result;
        if (roleId) {
            result = await PlexiAPI.updateRole(serverId, roleId, data);
        } else {
            result = await PlexiAPI.createRole(serverId, data);
        }
        
        if (result.error) {
            error.textContent = result.error.message || 'Failed to save role';
            return;
        }
        
        showToast(roleId ? 'Role updated' : 'Role created', 'success');
        modal.classList.add('hidden');
        loadServerRoles(serverId);
    });
    
    return modal;
}

async function deleteRole(serverId, roleId, roleName) {
    if (!confirm(`Are you sure you want to delete the role "${roleName}"?`)) return;
    
    const result = await PlexiAPI.deleteRole(serverId, roleId);
    if (result.error) {
        showToast('Failed to delete role: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Role deleted', 'success');
    loadServerRoles(serverId);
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

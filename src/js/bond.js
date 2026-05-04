/**
 * Plexichat Bond System - Client Support
 * 
 * This module provides client-side support for the Bond system:
 * - Display bonded server indicators
 * - Show remote users in member lists
 * - Handle cross-instance messaging UI
 * - Bond indicator badges
 */

var PlexiBond = window.PlexiBond || {
    // Active bonds cache
    activeBonds: new Map(),
    
    // Remote user cache (instance_id:user_id -> user_data)
    remoteUsers: new Map(),
    
    // Initialization state
    initialized: false,
    
    /**
     * Initialize Bond client support
     */
    init() {
        if (this.initialized) return;
        
        console.log('[Bond] Initializing client support');
        
        // Load active bonds
        this.loadBonds();
        
        // Set up WebSocket listener for bond events
        this.setupWebSocketListener();
        
        // Add bond indicators to existing UI
        this.addBondIndicators();
        
        this.initialized = true;
    },
    
    /**
     * Load active bonds from API
     */
    async loadBonds() {
        try {
            const response = await PlexiAPI.request('/bond/list');
            if (response && response.bonds) {
                response.bonds.forEach(bond => {
                    if (bond.status === 'active') {
                        this.activeBonds.set(bond.bond_id, bond);
                    }
                });
                console.log(`[Bond] Loaded ${this.activeBonds.size} active bonds`);
            }
        } catch (err) {
            console.log('[Bond] No bonds loaded (may not be licensed)');
        }
    },
    
    /**
     * Set up WebSocket listener for bond events
     */
    setupWebSocketListener() {
        // Listen for bond-related WebSocket events
        if (window.PlexiWebSocket && window.PlexiWebSocket.addEventListener) {
            window.PlexiWebSocket.addEventListener('bond_status', (event) => {
                this.handleBondStatusUpdate(event.detail);
            });
            
            window.PlexiWebSocket.addEventListener('bond_message', (event) => {
                this.handleBondMessage(event.detail);
            });
        }
    },
    
    /**
     * Handle bond status update from WebSocket
     */
    handleBondStatusUpdate(data) {
        console.log('[Bond] Status update:', data);
        
        switch (data.type) {
            case 'bond_created':
                this.activeBonds.set(data.bond_id, data);
                this.showBondNotification(`Bond established with ${data.remote_instance_id}`);
                break;
            case 'bond_broken':
                this.activeBonds.delete(data.bond_id);
                this.showBondNotification(`Bond with ${data.remote_instance_id} has been broken`);
                break;
            case 'bond_request':
                this.showBondRequestNotification(data);
                break;
        }
        
        // Refresh UI
        this.addBondIndicators();
    },
    
    /**
     * Handle bond message from WebSocket
     */
    handleBondMessage(data) {
        console.log('[Bond] Message received:', data);
        
        switch (data.message_type) {
            case 'channel_message':
                this.handleRemoteChannelMessage(data);
                break;
            case 'user_dm':
                this.handleRemoteDM(data);
                break;
            case 'typing':
                this.handleRemoteTyping(data);
                break;
            case 'presence':
                this.handleRemotePresence(data);
                break;
        }
    },
    
    /**
     * Handle channel message from remote instance
     */
    handleRemoteMessage(data) {
        const { channel_id, author, content, instance_id } = data.payload;
        
        // Cache remote user
        const userKey = `${instance_id}:${author.id}`;
        this.remoteUsers.set(userKey, {
            ...author,
            instance_id,
            is_remote: true
        });
        
        // Add message to channel if currently viewing
        if (window.PlexiChannels && window.PlexiChannels.currentChannelId === channel_id) {
            window.PlexiMessages?.renderRemoteMessage({
                id: `remote_${Date.now()}`,
                author_id: author.id,
                author: this.formatRemoteUser(author, instance_id),
                content: content,
                created_at: Date.now(),
                is_remote: true,
                instance_id
            });
        }
    },
    
    /**
     * Handle remote DM
     */
    handleRemoteDM(data) {
        const { author, content, instance_id } = data.payload;
        
        // Show notification
        this.showBondNotification(`New message from ${author.username} (remote)`);
        
        // Update DM list
        if (window.PlexiFriends) {
            window.PlexiFriends.addOrUpdateDM({
                user: this.formatRemoteUser(author, instance_id),
                last_message: content,
                is_remote: true,
                instance_id
            });
        }
    },
    
    /**
     * Handle remote typing indicator
     */
    handleRemoteTyping(data) {
        const { channel_id, user_id, instance_id } = data.payload;
        
        // Show typing indicator in channel
        if (window.PlexiTyping && window.PlexiChannels?.currentChannelId === channel_id) {
            const userKey = `${instance_id}:${user_id}`;
            const user = this.remoteUsers.get(userKey);
            
            window.PlexiTyping.showRemoteTyping({
                user_id: user_id,
                username: user?.username || 'Remote User',
                instance_id,
                is_remote: true
            });
        }
    },
    
    /**
     * Handle remote presence update
     */
    handleRemotePresence(data) {
        const { user_id, status, instance_id } = data.payload;
        
        // Update cached user presence
        const userKey = `${instance_id}:${user_id}`;
        const user = this.remoteUsers.get(userKey);
        if (user) {
            user.presence = status;
            this.remoteUsers.set(userKey, user);
        }
        
        // Update UI
        this.updateRemoteUserPresence(user_id, instance_id, status);
    },
    
    /**
     * Format remote user for display
     */
    formatRemoteUser(user, instance_id) {
        return {
            ...user,
            id: user.id,
            username: user.username,
            discriminator: user.discriminator || '0000',
            avatar_url: user.avatar_url,
            is_remote: true,
            instance_id,
            display_name: `${user.username}@${instance_id.slice(0, 8)}...`,
            badge: {
                type: 'bond',
                text: 'Bond',
                color: '#00b894'
            }
        };
    },
    
    /**
     * Add bond indicators to UI
     */
    addBondIndicators() {
        if (this.activeBonds.size === 0) return;
        
        // Add bond badge to server list
        this.addBondServerBadges();
        
        // Add bond indicator to channel member lists
        this.addBondMemberIndicators();
        
        // Add bond icon to header
        this.addBondHeaderIcon();
    },
    
    /**
     * Add bond badges to servers in the server list
     */
    addBondServerBadges() {
        // Find bonded servers and add bond badge
        document.querySelectorAll('.server-item').forEach(serverEl => {
            const serverId = serverEl.dataset.serverId;
            
            // Check if this server has active bonds
            this.activeBonds.forEach(bond => {
                // This would check server mappings in a full implementation
                if (!serverEl.querySelector('.bond-badge')) {
                    const badge = document.createElement('div');
                    badge.className = 'bond-badge';
                    badge.innerHTML = '<i class="icon-bond"></i>';
                    badge.title = `Bonded with ${bond.remote_instance_id}`;
                    serverEl.appendChild(badge);
                }
            });
        });
    },
    
    /**
     * Add bond indicators to member list
     */
    addBondMemberIndicators() {
        // Add 'Bonded Members' section to member list
        const memberList = document.querySelector('.member-list');
        if (!memberList) return;
        
        // Check if bonded section already exists
        if (memberList.querySelector('.bonded-members-section')) return;
        
        // Add bonded members section
        const bondedSection = document.createElement('div');
        bondedSection.className = 'bonded-members-section';
        bondedSection.innerHTML = `
            <h3 class="member-category">
                <i class="icon-bond"></i> Bonded Members
                <span class="count">${this.remoteUsers.size}</span>
            </h3>
            <div class="bonded-members-list"></div>
        `;
        
        memberList.appendChild(bondedSection);
        
        // Populate bonded members
        const bondedList = bondedSection.querySelector('.bonded-members-list');
        this.remoteUsers.forEach((user, key) => {
            const memberEl = this.createRemoteMemberElement(user);
            bondedList.appendChild(memberEl);
        });
    },
    
    /**
     * Create remote member element
     */
    createRemoteMemberElement(user) {
        const el = document.createElement('div');
        el.className = 'member-item remote-member';
        el.dataset.userId = user.id;
        el.dataset.instanceId = user.instance_id;
        
        el.innerHTML = `
            <div class="member-avatar">
                <img src="${user.avatar_url || '/static/img/default-avatar.png'}" alt="">
                <div class="status-indicator ${user.presence || 'offline'}"></div>
                <div class="bond-indicator" title="Remote user via Bond"></div>
            </div>
            <div class="member-info">
                <div class="member-name">
                    ${user.username}
                    <span class="bond-badge-small">BOND</span>
                </div>
                <div class="member-status">${user.custom_status || 'Remote User'}</div>
            </div>
        `;
        
        el.addEventListener('click', () => this.showRemoteUserProfile(user));
        
        return el;
    },
    
    /**
     * Update remote user presence in UI
     */
    updateRemoteUserPresence(userId, instanceId, status) {
        const userKey = `${instanceId}:${userId}`;
        const memberEl = document.querySelector(
            `.member-item[data-user-id="${userId}"][data-instance-id="${instanceId}"]`
        );
        
        if (memberEl) {
            const indicator = memberEl.querySelector('.status-indicator');
            if (indicator) {
                indicator.className = `status-indicator ${status}`;
            }
        }
    },
    
    /**
     * Show remote user profile
     */
    showRemoteUserProfile(user) {
        // Create modal for remote user profile
        const modal = document.createElement('div');
        modal.className = 'modal remote-user-profile';
        modal.innerHTML = `
            <div class="modal-backdrop"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <div class="user-banner bonded"></div>
                    <div class="user-avatar-large">
                        <img src="${user.avatar_url || '/static/img/default-avatar.png'}" alt="">
                        <div class="bond-badge-overlay" title="Bonded User">
                            <i class="icon-bond"></i>
                        </div>
                    </div>
                    <button class="modal-close">&times;</button>
                </div>
                <div class="modal-body">
                    <h2>${user.username}</h2>
                    <div class="remote-badge">
                        <i class="icon-bond"></i> Bonded User from ${user.instance_id.slice(0, 12)}...
                    </div>
                    <div class="user-actions">
                        <button class="btn btn-primary" onclick="PlexiBond.startRemoteDM('${user.id}', '${user.instance_id}')">
                            <i class="icon-message"></i> Send Message
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        // Close on backdrop click
        modal.querySelector('.modal-backdrop').addEventListener('click', () => {
            modal.remove();
        });
        
        modal.querySelector('.modal-close').addEventListener('click', () => {
            modal.remove();
        });
    },
    
    /**
     * Start DM with remote user
     */
    async startRemoteDM(userId, instanceId) {
        console.log(`[Bond] Starting DM with remote user ${userId}@${instanceId}`);
        
        // Find the bond for this instance
        let targetBond = null;
        this.activeBonds.forEach(bond => {
            if (bond.remote_instance_id === instanceId) {
                targetBond = bond;
            }
        });
        
        if (!targetBond) {
            alert('No active bond found for this user\'s instance');
            return;
        }
        
        // Create or open DM conversation
        if (window.PlexiFriends) {
            window.PlexiFriends.openOrCreateDM({
                user_id: userId,
                instance_id: instanceId,
                bond_id: targetBond.bond_id,
                is_remote: true
            });
        }
    },
    
    /**
     * Send message through bond
     */
    async sendBondMessage(bondId, channelId, content) {
        try {
            const response = await PlexiAPI.request(`/bond/${bondId}/message`, {
                method: 'POST',
                body: JSON.stringify({
                    message_type: 'channel_message',
                    payload: {
                        channel_id: channelId,
                        content: content,
                        author_id: window.PlexiState?.currentUser?.id
                    }
                })
            });
            
            return response;
        } catch (err) {
            console.error('[Bond] Failed to send message:', err);
            throw err;
        }
    },
    
    /**
     * Show bond notification
     */
    showBondNotification(message) {
        if (window.PlexiNotifications) {
            window.PlexiNotifications.show({
                title: 'Bond',
                message: message,
                type: 'info',
                icon: 'bond'
            });
        } else {
            console.log('[Bond] Notification:', message);
        }
    },
    
    /**
     * Show bond request notification
     */
    showBondRequestNotification(data) {
        const notification = document.createElement('div');
        notification.className = 'bond-request-notification';
        notification.innerHTML = `
            <div class="notification-content">
                <div class="notification-icon">
                    <i class="icon-bond"></i>
                </div>
                <div class="notification-text">
                    <h4>Bond Request</h4>
                    <p>${data.remote_instance_id} wants to establish a bond</p>
                </div>
                <div class="notification-actions">
                    <button class="btn btn-success" onclick="PlexiBond.approveRequest('${data.request_id}')">
                        Approve
                    </button>
                    <button class="btn btn-danger" onclick="PlexiBond.rejectRequest('${data.request_id}')">
                        Reject
                    </button>
                </div>
            </div>
        `;
        
        document.body.appendChild(notification);
        
        // Auto-remove after 30 seconds
        setTimeout(() => notification.remove(), 30000);
    },
    
    /**
     * Approve bond request
     */
    async approveRequest(requestId) {
        try {
            await PlexiAPI.request(`/bond/${requestId}/approve`, {
                method: 'POST',
                body: JSON.stringify({
                    selected_servers: [] // Would be populated from UI
                })
            });
            
            this.showBondNotification('Bond request approved');
            this.loadBonds(); // Reload bonds
        } catch (err) {
            console.error('[Bond] Failed to approve request:', err);
            alert('Failed to approve bond request');
        }
    },
    
    /**
     * Reject bond request
     */
    async rejectRequest(requestId) {
        try {
            await PlexiAPI.request(`/bond/${requestId}/reject`, {
                method: 'POST'
            });
            
            this.showBondNotification('Bond request rejected');
        } catch (err) {
            console.error('[Bond] Failed to reject request:', err);
        }
    },
    
    /**
     * Add bond header icon
     */
    addBondHeaderIcon() {
        const header = document.querySelector('.app-header');
        if (!header || header.querySelector('.bond-header-icon')) return;
        
        const icon = document.createElement('div');
        icon.className = 'bond-header-icon';
        icon.innerHTML = `
            <i class="icon-bond" title="${this.activeBonds.size} active bonds"></i>
            <span class="bond-count">${this.activeBonds.size}</span>
        `;
        icon.addEventListener('click', () => this.showBondPanel());
        
        header.appendChild(icon);
    },
    
    /**
     * Show bond panel
     */
    showBondPanel() {
        const panel = document.createElement('div');
        panel.className = 'modal bond-panel';
        
        let bondsHtml = '';
        this.activeBonds.forEach(bond => {
            bondsHtml += `
                <div class="bond-item">
                    <div class="bond-info">
                        <div class="bond-instance">${bond.remote_instance_id}</div>
                        <div class="bond-url">${bond.remote_url}</div>
                        <div class="bond-status ${bond.status}">${bond.status}</div>
                    </div>
                    <div class="bond-actions">
                        <button class="btn btn-sm btn-danger" onclick="PlexiBond.breakBond('${bond.bond_id}')">
                            Break Bond
                        </button>
                    </div>
                </div>
            `;
        });
        
        panel.innerHTML = `
            <div class="modal-backdrop"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2><i class="icon-bond"></i> Bond Connections</h2>
                    <button class="modal-close">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="bond-list">
                        ${bondsHtml || '<p class="empty">No active bonds</p>'}
                    </div>
                    <div class="bond-actions-footer">
                        <button class="btn btn-primary" onclick="PlexiBond.showCreateBondDialog()">
                            <i class="icon-add"></i> Add Bond
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        document.body.appendChild(panel);
        
        panel.querySelector('.modal-backdrop').addEventListener('click', () => panel.remove());
        panel.querySelector('.modal-close').addEventListener('click', () => panel.remove());
    },
    
    /**
     * Show create bond dialog
     */
    showCreateBondDialog() {
        const url = prompt('Enter remote instance URL:');
        if (!url) return;
        
        this.createBond(url);
    },
    
    /**
     * Create bond request
     */
    async createBond(remoteUrl) {
        try {
            const response = await PlexiAPI.request('/bond/request', {
                method: 'POST',
                body: JSON.stringify({ remote_url: remoteUrl })
            });
            
            this.showBondNotification(`Bond request sent to ${remoteUrl}`);
        } catch (err) {
            console.error('[Bond] Failed to create bond:', err);
            alert('Failed to create bond: ' + err.message);
        }
    },
    
    /**
     * Break bond
     */
    async breakBond(bondId) {
        if (!confirm('Are you sure you want to break this bond?')) return;
        
        try {
            await PlexiAPI.request(`/bond/${bondId}/break`, {
                method: 'POST'
            });
            
            this.activeBonds.delete(bondId);
            this.showBondNotification('Bond broken');
            this.addBondIndicators(); // Refresh UI
        } catch (err) {
            console.error('[Bond] Failed to break bond:', err);
            alert('Failed to break bond');
        }
    }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => PlexiBond.init());
} else {
    PlexiBond.init();
}

// Export for global access
window.PlexiBond = PlexiBond;

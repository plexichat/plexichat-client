/**
 * Plexichat WebSocket Connection Handler
 */

const WS_OPCODES = {
    DISPATCH: 0,
    HEARTBEAT: 1,
    IDENTIFY: 2,
    PRESENCE_UPDATE: 3,
    VOICE_STATE_UPDATE: 4,
    RESUME: 6,
    RECONNECT: 7,
    REQUEST_GUILD_MEMBERS: 8,
    INVALID_SESSION: 9,
    HELLO: 10,
    HEARTBEAT_ACK: 11,
    SERVER_STATUS: 12,
    VERSION_CHECK: 13,
    // Voice signaling opcodes
    VOICE_CONNECT: 20,
    VOICE_DISCONNECT: 21,
    VOICE_SDP_OFFER: 22,
    VOICE_SDP_ANSWER: 23,
    VOICE_ICE_CANDIDATE: 24,
    VOICE_SPEAKING: 25,
    VOICE_QUALITY: 26,
    // Application interaction opcodes
    INTERACTION_CREATE: 30,
    INTERACTION_RESPONSE: 31,
    // Typing indicator opcodes
    TYPING_START: 40,
    TYPING_STOP: 41
};

const WebSocketManager = {
    url: null,
    heartbeatInterval: null,
    reconnectTimeout: null,
    lastSequence: null,
    sessionId: null,
    isTabHidden: false,
    wasConnectedBeforeHide: false,
    
    connect() {
        if (AppState.ws && AppState.ws.readyState === WebSocket.OPEN) return;
        
        // Don't try to connect if tab is hidden
        if (this.isTabHidden) {
            return;
        }
        
        // Use the URL from server config, or fallback to default
        let host = window.location.host;
        // Tailscale funnels use standard 443 port, don't append :8000 for them
        // Also strip :8443 if we are on the client funnel but API is on standard funnel
        if (host.includes('.ts.net')) {
            host = host.split(':')[0]; // Strip ANY port for funnel domains
        } else {
            host = host.replace(':5000', ':8000');
        }
        
        this.url = window.PLEXICHAT_WS_URL || 
                   (window.location.protocol === 'https:' ? 'wss://' : 'ws://') + 
                   host + '/gateway';
        
        try {
            AppState.ws = new WebSocket(this.url);
            AppState.ws.onopen = () => this.onOpen();
            AppState.ws.onmessage = (e) => this.onMessage(e);
            AppState.ws.onclose = (e) => this.onClose(e);
            AppState.ws.onerror = (e) => this.onError(e);
        } catch (err) {
            console.error('WebSocket connection failed:', err);
            this.scheduleReconnect();
        }
    },
    
    /**
     * Setup visibility change handler to gracefully handle tab hide/show
     */
    setupVisibilityHandler() {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.isTabHidden = true;
                this.wasConnectedBeforeHide = this.isConnected();
                // Clear any pending reconnect attempts
                if (this.reconnectTimeout) {
                    clearTimeout(this.reconnectTimeout);
                    this.reconnectTimeout = null;
                }
            } else {
                this.isTabHidden = false;
                // Tab became visible again - reconnect if we were connected before
                if (this.wasConnectedBeforeHide && !this.isConnected()) {
                    console.log('Tab visible again, reconnecting WebSocket...');
                    AppState.wsReconnectAttempts = 0; // Reset attempts for fresh reconnect
                    this.connect();
                }
            }
        });
    },
    
    onOpen() {
        console.log('WebSocket connected');
        AppState.wsReconnectAttempts = 0;
        this.canResume = false; // Reset resume flag
        // Notify app that WS is connected (stops redundant polling)
        if (typeof onWebSocketStateChange === 'function') {
            onWebSocketStateChange(true);
        }
    },
    
    onMessage(event) {
        try {
            const data = JSON.parse(event.data);
            this.handleMessage(data);
        } catch (err) {
            console.error('Failed to parse WebSocket message:', err);
        }
    },
    
    handleMessage(data) {
        const { op, d, s, t } = data;
        
        if (s) this.lastSequence = s;
        
        switch (op) {
            case WS_OPCODES.HELLO:
                this.startHeartbeat(d.heartbeat_interval);
                // Try to resume if we have a session, otherwise identify
                if (this.canResume && this.sessionId) {
                    this.resume();
                } else {
                    this.identify();
                }
                break;
                
            case WS_OPCODES.HEARTBEAT_ACK:
                break;
                
            case WS_OPCODES.DISPATCH:
                this.handleDispatch(t, d);
                break;
                
            case WS_OPCODES.RECONNECT:
                this.reconnect();
                break;
                
            case WS_OPCODES.INVALID_SESSION:
                this.sessionId = null;
                setTimeout(() => this.identify(), 1000);
                break;
                
            case WS_OPCODES.SERVER_STATUS:
                this.handleServerStatus(d);
                break;
                
            case WS_OPCODES.VERSION_CHECK:
                if (d.update_required) {
                    showToast('Client update required. Please refresh the page.', 'warning');
                }
                break;
                
            case WS_OPCODES.VOICE_SDP_ANSWER:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSDPAnswer(d);
                }
                break;
                
            case WS_OPCODES.VOICE_ICE_CANDIDATE:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleICECandidate(d);
                }
                break;
                
            case WS_OPCODES.VOICE_SPEAKING:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSpeakingUpdate(d);
                }
                break;
        }
    },
    
    handleDispatch(eventType, data) {
        switch (eventType) {
            case 'READY':
                this.sessionId = data.session_id;
                if (data.user) {
                    AppState.currentUser = data.user;
                    updateUserPanel();
                }
                // Get user's preferred connected status (default: online)
                // This is what status to show when connected - can be online, dnd, or invisible
                const preferredStatus = localStorage.getItem('plexichat-connected-status') || 'online';
                const displayStatus = preferredStatus === 'invisible' ? 'offline' : preferredStatus;
                
                // Set presence immediately via WebSocket
                this.updatePresence(preferredStatus);
                
                // Update the user panel status display immediately
                const statusDisplay = document.getElementById('status-display');
                const presenceDot = document.getElementById('user-presence-dot');
                if (statusDisplay) {
                    statusDisplay.textContent = formatUserStatus ? formatUserStatus(displayStatus) : (displayStatus.charAt(0).toUpperCase() + displayStatus.slice(1));
                }
                if (presenceDot) {
                    presenceDot.className = `presence-dot ${displayStatus}`;
                }
                
                // Store current status in AppState
                AppState.currentUserStatus = preferredStatus;
                
                // Also update presence via API as fallback
                if (typeof PlexiAPI !== 'undefined') {
                    PlexiAPI.updatePresence(preferredStatus).catch((err) => {
                        console.warn('Failed to set presence via API:', err);
                    });
                }
                
                // Refresh members list to get updated presence data
                // This ensures presence dots are accurate after WebSocket connects
                // Small delay to ensure presence update has propagated
                if (AppState.currentServer?.id && typeof loadMembers === 'function') {
                    setTimeout(() => {
                        loadMembers(AppState.currentServer.id).catch((err) => {
                            console.warn('Failed to refresh members on connect:', err);
                        });
                    }, 500);
                }
                break;
                
            case 'MESSAGE_CREATE':
                handleNewMessage(data);
                // Mark server activity indicator
                if (data.guild_id && typeof markServerActivity === 'function') {
                    // Only mark if not the current channel/server
                    const isCurrentChannel = AppState.currentChannel && String(AppState.currentChannel.id) === String(data.channel_id);
                    if (!isCurrentChannel) {
                        markServerActivity(data.guild_id, true);
                    }
                }
                // Trigger notification
                if (typeof NotificationManager !== 'undefined') {
                    NotificationManager.onNewMessage(data);
                }
                break;
                
            case 'MESSAGE_UPDATE':
                handleMessageUpdate(data);
                break;
                
            case 'MESSAGE_DELETE':
                handleMessageDelete(data, {
                    onMessageDeleteRender: (data) => {
                        const activeChannelId = AppState.currentChannel?.id;
                        const eventChannelId = data.channel_id;
                        if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
                            if (typeof renderMessages === 'function') {
                                renderMessages(activeChannelId);
                            }
                        }
                    }
                });
                break;
                
            case 'MESSAGE_ACK':
                if (typeof handleMessageAck === 'function') {
                    handleMessageAck(data);
                } else if (window.MessageState && typeof window.MessageState.handleMessageAck === 'function') {
                    window.MessageState.handleMessageAck(data);
                }
                break;
                
            case 'MESSAGE_REACTION_ADD':
                handleReactionAdd(data);
                break;
                
            case 'MESSAGE_REACTION_REMOVE':
                handleReactionRemove(data);
                break;
                
            case 'GUILD_CREATE':
                handleServerCreate(data);
                break;
                
            case 'GUILD_UPDATE':
                handleServerUpdate(data);
                break;
                
            case 'GUILD_DELETE':
                handleServerDelete(data);
                break;
                
            case 'CHANNEL_CREATE':
                handleChannelCreate(data);
                break;
                
            case 'CHANNEL_UPDATE':
                handleChannelUpdate(data);
                break;
                
            case 'CHANNEL_DELETE':
                handleChannelDelete(data);
                break;
                
            case 'GUILD_MEMBER_ADD':
                handleMemberAdd(data);
                break;
                
            case 'GUILD_MEMBER_UPDATE':
                handleMemberUpdate(data);
                break;
                
            case 'GUILD_MEMBER_REMOVE':
                handleMemberRemove(data);
                break;
                
            case 'GUILD_MEMBERS_CHUNK':
                if (typeof handleMembersChunk === 'function') {
                    handleMembersChunk(data);
                }
                break;
                
            case 'PRESENCE_UPDATE':
                handlePresenceUpdate(data);
                // Update own status display if it's our presence (compare as strings)
                if (String(data.user_id) === String(AppState.currentUser?.id)) {
                    const statusDisplay = document.getElementById('status-display');
                    const presenceDot = document.getElementById('user-presence-dot');
                    if (statusDisplay) {
                        const statusText = data.status === 'online' ? 'Online' : 
                                          data.status === 'idle' ? 'Away' :
                                          data.status === 'dnd' ? 'Busy' :
                                          data.status === 'invisible' ? 'Invisible' : 'Offline';
                        statusDisplay.textContent = data.custom_status || statusText;
                    }
                    if (presenceDot) {
                        presenceDot.className = `presence-dot ${data.status}`;
                    }
                }
                // Update friend list presence indicators
                updateFriendPresence(data.user_id, data.status);
                break;
                
            case 'TYPING_START':
                handleTypingStart(data);
                break;
                
            case 'TYPING_STOP':
                handleTypingStop(data);
                break;
                
            case 'RELATIONSHIP_ADD':
                handleRelationshipAdd(data);
                // Trigger notification for friend requests
                if (data.status === 'pending_incoming' && typeof NotificationManager !== 'undefined') {
                    NotificationManager.onFriendRequest(data);
                }
                break;
                
            case 'RELATIONSHIP_REMOVE':
                handleRelationshipRemove(data);
                break;
                
            case 'VOICE_STATE_UPDATE':
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleVoiceStateUpdate(data);
                }
                break;
                
            case 'VOICE_SERVER_UPDATE':
                // Voice server info received after connecting to voice channel
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleVoiceServerUpdate(data);
                }
                break;
                
            case 'SECURITY_LOGOUT':
                this.handleSecurityLogout(data);
                break;

            case 'NOTIFICATION_CREATE':
                if (typeof NotificationManager !== 'undefined') {
                    NotificationManager.loadNotifications(true);
                }
                break;

            case 'NOTIFICATION_UPDATE':
                if (typeof NotificationManager !== 'undefined') {
                    if (data.all_read) {
                        NotificationManager.notifications.forEach(n => n.read = true);
                        NotificationManager.unreadCount = 0;
                        NotificationManager.updateBadge();
                        NotificationManager.renderNotifications();
                    } else if (data.id) {
                        const notif = NotificationManager.notifications.find(n => String(n.id) === String(data.id));
                        if (notif && !notif.read && data.read) {
                            notif.read = true;
                            NotificationManager.unreadCount = Math.max(0, NotificationManager.unreadCount - 1);
                            NotificationManager.updateBadge();
                            NotificationManager.renderNotifications();
                        }
                    }
                }
                break;

            case 'NOTIFICATION_DELETE':
                if (typeof NotificationManager !== 'undefined') {
                    NotificationManager.loadNotifications();
                }
                break;
        }
    },
    
    handleSecurityLogout(data) {
        console.warn('Security logout received:', data.message);
        
        // Disable automatic reconnect for this connection
        this.sessionId = null;
        this.disconnect();
        
        // Show security precaution modal
        const modal = document.createElement('div');
        modal.id = 'security-logout-modal';
        modal.className = 'modal';
        
        // Determine help link if features are available
        let helpLinkHtml = '';
        if (typeof PlexiAPI !== 'undefined') {
            const apiBase = PlexiAPI.baseUrl.replace(/\/api\/v1$/, '');
            helpLinkHtml = `
                <div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--border-color); font-size: 0.9rem;">
                    <a href="${apiBase}/docs/api/security-logout" target="_blank" style="color: var(--accent); text-decoration: none;">
                        Learn more about why you were logged out &rarr;
                    </a>
                </div>
            `;
        }

        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning">
                <div class="modal-header">
                    <h2>Security Precaution</h2>
                </div>
                <div class="modal-body">
                    <p>${data.message || 'As a security precaution, you have been logged out of all devices.'}</p>
                    <p style="margin-top: 1rem;">Your session has been invalidated. You may log in again to resume access.</p>
                    ${helpLinkHtml}
                </div>
                <div class="modal-actions">
                    <button class="btn btn-primary" onclick="window.location.href='/login?force_logout=1'">Go to Login</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Also clear local data
        localStorage.removeItem('plexichat-token');
        localStorage.removeItem('plexichat_token');
        localStorage.removeItem('plexichat_user');
        if (typeof PlexiAPI !== 'undefined') {
            PlexiAPI.token = null;
        }
        if (typeof clearCache === 'function') clearCache();
    },
    
    handleServerStatus(data) {
        if (data.state === 'shutting_down' || data.state === 'maintenance') {
            const modal = document.getElementById('server-shutdown-modal');
            const msgEl = document.getElementById('shutdown-message');
            const detailsEl = document.getElementById('shutdown-details');
            
            if (modal && msgEl) {
                msgEl.textContent = data.message || 'The server is undergoing maintenance.';
                if (detailsEl && data.estimated_downtime_seconds) {
                    const mins = Math.ceil(data.estimated_downtime_seconds / 60);
                    detailsEl.textContent = `Estimated downtime: ${mins} minute${mins !== 1 ? 's' : ''}`;
                }
                modal.classList.remove('hidden');
            }
            
            showToast(data.message || 'Server is shutting down', 'warning');
        }
    },
    
    startHeartbeat(interval) {
        this.stopHeartbeat();
        this.heartbeatInterval = setInterval(() => {
            this.send({ op: WS_OPCODES.HEARTBEAT, d: this.lastSequence });
        }, interval);
    },
    
    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    },
    
    identify() {
        // Get token from PlexiAPI (set during init) or fallback to window variable
        const token = (typeof PlexiAPI !== 'undefined' && PlexiAPI.token) || window.PLEXICHAT_TOKEN || '';
        if (!token) {
            console.warn('No auth token available for WebSocket connection - attempting refresh');
            if (typeof PlexiAPI !== 'undefined' && typeof PlexiAPI.refreshToken === 'function') {
                PlexiAPI.refreshToken().then((result) => {
                    if (result && !result.error && result.token) {
                        console.log('Token refreshed successfully, identifying...');
                        this.identify(); // Retry with new token
                    } else {
                        console.error('Token refresh failed - cannot connect WebSocket');
                    }
                }).catch((e) => {
                    console.error('Token refresh failed - cannot connect WebSocket:', e);
                });
            }
            return;
        }
        
        this.send({
            op: WS_OPCODES.IDENTIFY,
            d: {
                token: token,
                intents: 32509, // All non-privileged intents (guilds, messages, typing, reactions, DMs)
                properties: {
                    os: navigator.platform,
                    browser: 'Plexichat Web Client',
                    device: 'web'
                },
                compress: false
            }
        });
    },
    
    resume() {
        const token = (typeof PlexiAPI !== 'undefined' && PlexiAPI.token) || window.PLEXICHAT_TOKEN || '';
        if (!token || !this.sessionId) {
            console.warn('Cannot resume: missing token or session ID');
            this.identify();
            return;
        }
        
        this.send({
            op: WS_OPCODES.RESUME,
            d: {
                token: token,
                session_id: this.sessionId,
                seq: this.lastSequence || 0
            }
        });
    },
    
    send(data) {
        if (AppState.ws && AppState.ws.readyState === WebSocket.OPEN) {
            AppState.ws.send(JSON.stringify(data));
        }
    },
    
    isConnected() {
        return AppState.ws && AppState.ws.readyState === WebSocket.OPEN;
    },
    
    updatePresence(status, customStatus = null, customEmoji = null) {
        this.send({
            op: WS_OPCODES.PRESENCE_UPDATE,
            d: { status, custom_status: customStatus, custom_emoji: customEmoji }
        });
    },
    
    /**
     * Send typing start indicator via WebSocket
     * @param {string|number} channelId - Channel ID where user is typing
     */
    sendTypingStart(channelId) {
        this.send({
            op: WS_OPCODES.TYPING_START,
            d: { channel_id: String(channelId) }
        });
    },
    
    /**
     * Send typing stop indicator via WebSocket
     * @param {string|number} channelId - Channel ID where user stopped typing
     */
    sendTypingStop(channelId) {
        this.send({
            op: WS_OPCODES.TYPING_STOP,
            d: { channel_id: String(channelId) }
        });
    },
    
    onClose(event) {
        // Don't log or show errors if tab is hidden - this is expected behavior
        if (!this.isTabHidden) {
            console.log('WebSocket closed:', event.code, event.reason);
        }
        this.stopHeartbeat();
        
        // Notify app that WS is disconnected (resumes polling)
        if (typeof onWebSocketStateChange === 'function') {
            onWebSocketStateChange(false);
        }
        
        // Don't try to reconnect if tab is hidden
        if (this.isTabHidden) {
            return;
        }
        
        // Non-reconnectable codes that require user action
        const nonReconnectCodes = [4004, 4010, 4011, 4012, 4013, 4014, 4015];
        // Resumable codes where we can try to resume the session
        const resumableCodes = [4000, 4001, 4002, 4003, 4005, 4007, 4008, 4009];
        
        if (nonReconnectCodes.includes(event.code)) {
            if (event.code === 4015) {
                showToast('Client version outdated. Please refresh the page.', 'error');
            } else if (event.code === 4004) {
                showToast('Authentication failed. Redirecting to login...', 'error');
                // Clear session and redirect after a short delay
                this.sessionId = null;
                setTimeout(() => {
                    if (typeof handleAuthFailure === 'function') {
                        handleAuthFailure('WebSocket auth failed (code 4004)');
                    } else {
                        window.location.href = '/login?force_logout=1';
                    }
                }, 1000);
                return; // Don't try to reconnect
            }
            // Clear session on other auth failures
            if (event.code === 4004) {
                this.sessionId = null;
            }
        } else if (resumableCodes.includes(event.code) && this.sessionId) {
            // Try to resume session
            this.canResume = true;
            this.scheduleReconnect();
        } else {
            this.scheduleReconnect();
        }
    },
    
    onError(error) {
        // Don't log errors if tab is hidden - this is expected when tab is unloaded
        if (this.isTabHidden) {
            return;
        }
        
        console.error('WebSocket error:', error);
        
        // Check if this might be a certificate issue with HTTPS/WSS
        if (this.url && this.url.startsWith('wss://') && AppState.wsReconnectAttempts === 0) {
            // First connection attempt failed on WSS - likely certificate issue
            const serverUrl = this.url.replace('wss://', 'https://').replace('/gateway', '');
            this.showCertificateWarning(serverUrl);
        }
    },
    
    showCertificateWarning(serverUrl) {
        // Check if warning already shown
        if (document.getElementById('cert-warning-modal')) return;
        
        const modal = document.createElement('div');
        modal.id = 'cert-warning-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning">
                <div class="modal-header">
                    <h2>⚠️ Connection Issue</h2>
                </div>
                <div class="modal-body">
                    <p>Unable to establish a secure WebSocket connection.</p>
                    <p>If the server uses a self-signed certificate, you need to accept it first:</p>
                    <ol style="text-align: left; margin: 1rem 0;">
                        <li>Click the button below to open the server in a new tab</li>
                        <li>Accept the certificate warning in your browser</li>
                        <li>Close that tab and refresh this page</li>
                    </ol>
                </div>
                <div class="modal-actions">
                    <a href="${serverUrl}/docs" target="_blank" class="btn btn-primary">Open Server</a>
                    <button class="btn btn-secondary" onclick="this.closest('.modal').remove()">Dismiss</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    },
    
    scheduleReconnect() {
        if (this.reconnectTimeout) return;
        
        AppState.wsReconnectAttempts++;
        // Add jitter to prevent thundering herd
        const jitter = Math.random() * 1000;
        const delay = Math.min(1000 * Math.pow(2, AppState.wsReconnectAttempts), 30000) + jitter;
        
        console.log(`Reconnecting in ${Math.round(delay)}ms (attempt ${AppState.wsReconnectAttempts})`);
        
        this.reconnectTimeout = setTimeout(() => {
            this.reconnectTimeout = null;
            this.connect();
        }, delay);
    },
    
    reconnect() {
        if (AppState.ws) {
            AppState.ws.close();
        }
        this.connect();
    },
    
    disconnect() {
        this.stopHeartbeat();
        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }
        if (AppState.ws) {
            AppState.ws.close();
            AppState.ws = null;
        }
    }
};

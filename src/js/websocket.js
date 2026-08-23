/**
 * Plexichat WebSocket Connection Handler
 */

var WS_OPCODES = window.WS_OPCODES || {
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
    TYPING_STOP: 41,
    // Channel ratchet (server-managed message encryption)
    RATCHET_UPDATE: 50,
    // Artifact real-time fabric (collaborative editors, whiteboards, canvases)
    ARTIFACT_SUBSCRIBE: 60,
    ARTIFACT_UNSUBSCRIBE: 61,
    ARTIFACT_OP: 62,
    ARTIFACT_SYNC: 63,
    // PlexiSum real-time fabric (collaborative workbooks)
    SUM_SUBSCRIBE: 64,
    SUM_UNSUBSCRIBE: 65,
    SUM_OP: 66,
    SUM_SYNC: 67
};

var WebSocketManager = window.WebSocketManager || {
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

        this.url = window.PLEXICHAT_WS_URL;

        if (!this.url) {
            const cfg = window.PLEXICHAT_CONFIG || {};
            if (cfg.serverUrl) {
                const protocol = cfg.serverUrl.startsWith('https') ? 'wss:' : 'ws:';
                const host = new URL(cfg.serverUrl).host;
                this.url = protocol + '//' + host + '/gateway';
            }
        }

        if (!this.url) {
            let host = window.location.host;
            host = host.replace(':5000', ':8000');
            this.url = (window.location.protocol === 'https:' ? 'wss://' : 'ws://') +
                host + '/gateway';
        }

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
        // NOTE: canResume is deliberately NOT reset here. The flag must
        // survive the socket-open event so that HELLO-after-reconnect takes
        // the resume() branch; it is only cleared when the server invalidates
        // the session (INVALID_SESSION) or a fresh READY replaces it.
        this._certWarningShown = false; // Reset cert-warning flag after a successful connect
        // Auto-close the certificate warning modal if it was showing
        const certModal = document.getElementById('cert-warning-modal');
        if (certModal) certModal.remove();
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
                this._lastHeartbeatAckAt = Date.now();
                break;

            case WS_OPCODES.DISPATCH:
                // De-duplicate replayed events: after a RESUME the server
                // replays buffered events with s > client_seq, but any event
                // delivered live during that window is also streamed again.
                if (s && this.lastAppliedSequence && s <= this.lastAppliedSequence) {
                    break;
                }
                if (s) this.lastAppliedSequence = s;
                this.handleDispatch(t, d);
                break;

            case WS_OPCODES.RECONNECT:
                this.reconnect();
                break;

            case WS_OPCODES.INVALID_SESSION:
                this.sessionId = null;
                this.canResume = false; // Server rejected the session; must re-identify
                setTimeout(() => this.identify(), 1000);
                break;

            case WS_OPCODES.RATCHET_UPDATE:
                // The server sends ratchet rotations as a raw op-50 frame
                // (not a DISPATCH), so route it explicitly.
                this.handleDispatch(t || 'RATCHET_UPDATE', d);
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

            case WS_OPCODES.VOICE_SDP_OFFER:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSDPOffer(d);
                }
                break;

            case WS_OPCODES.VOICE_ICE_CANDIDATE:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleICECandidate(d);
                }
                break;

            case WS_OPCODES.VOICE_QUALITY:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleQualityUpdate(d);
                }
                break;

            case WS_OPCODES.VOICE_SPEAKING:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSpeakingUpdate(d);
                }
                break;

            case WS_OPCODES.ARTIFACT_OP: {
                const artifactId = d && d.artifact_id;
                const op = d && d.op;
                if (artifactId != null && op && typeof op.op_type !== 'undefined') {
                    if (typeof window.ArtifactEditor !== 'undefined' &&
                        typeof window.ArtifactEditor.handleRemoteOp === 'function') {
                        window.ArtifactEditor.handleRemoteOp(artifactId, d.actor_id, op);
                    }
                    if (typeof window.WhiteboardManager !== 'undefined' &&
                        typeof window.WhiteboardManager.handleRemoteOp === 'function') {
                        window.WhiteboardManager.handleRemoteOp(artifactId, d.actor_id, op);
                    }
                    if (typeof window.PlexiscribeManager !== 'undefined' &&
                        typeof window.PlexiscribeManager.handleRemoteOp === 'function') {
                        window.PlexiscribeManager.handleRemoteOp(artifactId, d.actor_id, op, d.seq);
                    }
                    if (typeof window.PlexiscriptManager !== 'undefined' &&
                        typeof window.PlexiscriptManager.handleRemoteOp === 'function') {
                        window.PlexiscriptManager.handleRemoteOp(artifactId, d.actor_id, op);
                    }
                }
                break;
            }

            case WS_OPCODES.ARTIFACT_SYNC: {
                const artifactId = d && d.artifact_id;
                const snapshot = d && d.snapshot;
                if (artifactId != null && snapshot) {
                    if (typeof window.ArtifactEditor !== 'undefined' &&
                        typeof window.ArtifactEditor.handleRemoteSync === 'function') {
                        window.ArtifactEditor.handleRemoteSync(artifactId, snapshot);
                    }
                    if (typeof window.WhiteboardManager !== 'undefined' &&
                        typeof window.WhiteboardManager.handleRemoteSync === 'function') {
                        window.WhiteboardManager.handleRemoteSync(artifactId, snapshot);
                    }
                    if (typeof window.PlexiscribeManager !== 'undefined' &&
                        typeof window.PlexiscribeManager.handleRemoteSync === 'function') {
                        window.PlexiscribeManager.handleRemoteSync(artifactId, snapshot, d.ops);
                    }
                    if (typeof window.PlexiscriptManager !== 'undefined' &&
                        typeof window.PlexiscriptManager.handleRemoteSync === 'function') {
                        window.PlexiscriptManager.handleRemoteSync(artifactId, snapshot);
                    }
                }
                break;
            }

            case WS_OPCODES.SUM_OP: {
                if (typeof window.SumRealtime !== 'undefined' &&
                    typeof window.SumRealtime.handleGatewayOp === 'function') {
                    window.SumRealtime.handleGatewayOp(d);
                }
                break;
            }

            case WS_OPCODES.SUM_SYNC: {
                if (typeof window.SumRealtime !== 'undefined' &&
                    typeof window.SumRealtime.handleGatewaySync === 'function') {
                    window.SumRealtime.handleGatewaySync(d);
                }
                break;
            }
        }
    },

    handleDispatch(eventType, data) {
        switch (eventType) {
            case 'READY': {
                this.sessionId = data.session_id;
                if (data.user) {
                    AppState.currentUser = data.user;
                    updateUserPanel();
                }
                // Update the user panel status display based on server-provided data or local fallback
                const status = data.user?.presence?.status || localStorage.getItem('plexichat-connected-status') || 'online';
                const displayStatus = status === 'invisible' ? 'offline' : status;

                const statusDisplay = document.getElementById('status-display');
                const presenceDot = document.getElementById('user-presence-dot');
                if (statusDisplay) {
                    statusDisplay.textContent = typeof formatUserStatus !== 'undefined' ? formatUserStatus(displayStatus) : (displayStatus.charAt(0).toUpperCase() + displayStatus.slice(1));
                }
                if (presenceDot) {
                    presenceDot.className = `presence-dot ${displayStatus}`;
                }

                AppState.currentUserStatus = status;
                // A fresh session (initial connect or full re-identify after a
                // reconnect) also drops server-side Sum subscriptions; re-pin
                // any that an open workspace still holds.
                if (typeof window.SumRealtime !== 'undefined' &&
                    typeof window.SumRealtime.resubscribeAll === 'function') {
                    window.SumRealtime.resubscribeAll();
                }
                break;
            }

            case 'RESUMED': {
                // A resumed session is a fresh connection: re-establish any
                // active PlexiSum workbook subscriptions that the server
                // dropped when the previous connection closed.
                if (typeof window.SumRealtime !== 'undefined' &&
                    typeof window.SumRealtime.resubscribeAll === 'function') {
                    window.SumRealtime.resubscribeAll();
                }
                break;
            }

            case 'MESSAGE_CREATE': {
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
            }

            case 'MESSAGE_UPDATE':
                handleMessageUpdate(data);
                break;

            case 'MESSAGE_DELETE':
                handleMessageDelete(data, {
                    onMessageDeleteRender: (data) => {
                        const activeChannelId = AppState.currentChannel?.id;
                        const eventChannelId = data.channel_id;
                        if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
                            const msgId = data.id || data.message_id;
                            const el = document.querySelector(`[data-message-id="${escapeCssSelector(msgId)}"]`);
                            if (el) el.remove();
                        }
                    }
                });
                break;

            case 'RATCHET_UPDATE': {
                // The server sends `conversation_id`; older clients expected
                // `channel_id`. Accept both so key caches are always cleared.
                const ratchetChannelId = data && (data.conversation_id !== undefined ? data.conversation_id : data.channel_id);
                if (ratchetChannelId !== undefined && ratchetChannelId !== null) {
                    try {
                        if (window.RatchetIntervalCache && typeof window.RatchetIntervalCache.delete === 'function') {
                            window.RatchetIntervalCache.delete(ratchetChannelId);
                        }
                        const inst = window.__plexiRatchetInstance;
                        if (inst && typeof inst.invalidate === 'function') {
                            inst.invalidate(ratchetChannelId);
                        }
                    } catch (err) {
                        void err;
                    }
                }
                break;
            }

            case 'MESSAGE_ACK':
                if (typeof handleMessageAck === 'function') {
                    handleMessageAck(data);
                } else if (window.MessageState && typeof window.MessageState.handleMessageAck === 'function') {
                    window.MessageState.handleMessageAck(data);
                }
                break;

            case 'MESSAGE_REACTION_ADD': {
                if (window.MessageState && typeof window.MessageState.handleReactionAdd === 'function') {
                    window.MessageState.handleReactionAdd(data, (messageOrId) => {
                        const channelId = typeof messageOrId === 'object' ? messageOrId.channel_id : messageOrId;
                        if (typeof window.renderMessages === 'function' && String(AppState.currentChannel?.id) === String(channelId)) {
                            window.renderMessages(channelId);
                        }
                    });
                }
                break;
            }

            case 'MESSAGE_REACTION_REMOVE': {
                if (window.MessageState && typeof window.MessageState.handleReactionRemove === 'function') {
                    window.MessageState.handleReactionRemove(data, (messageOrId) => {
                        const channelId = typeof messageOrId === 'object' ? messageOrId.channel_id : messageOrId;
                        if (typeof window.renderMessages === 'function' && String(AppState.currentChannel?.id) === String(channelId)) {
                            window.renderMessages(channelId);
                        }
                    });
                }
                break;
            }

            case 'MESSAGE_BOOKMARK_ADD': {
                // Live-update the bookmarks modal if it's open
                const bmModal = document.getElementById('bookmarks-modal');
                if (bmModal && !bmModal.classList.contains('hidden')) {
                    const list = bmModal.querySelector('#bookmarks-list');
                    if (list) {
                        const empty = list.querySelector('.feature-empty');
                        if (empty) empty.remove();
                        const exists = list.querySelector(`[data-bookmark-id="${data.bookmark_id}"]`);
                        if (!exists && data.message_id) {
                            const item = document.createElement('div');
                            item.className = 'feature-list-item';
                            item.dataset.bookmarkId = data.bookmark_id || '';
                            item.innerHTML = `
                                <div class="feature-item-icon"><i class="ph ph-bookmark"></i></div>
                                <div class="feature-item-content">
                                    <div class="feature-item-title">${escapeHtml(data.label || (data.message_content || '').substring(0, 80) || 'Bookmarked message')}</div>
                                    <div class="feature-item-preview">${escapeHtml((data.message_content || '').substring(0, 120))}</div>
                                    <div class="feature-item-meta">${typeof formatTimestamp === 'function' ? formatTimestamp(data.created_at) : ''}</div>
                                </div>
                                <button class="icon-btn feature-item-remove" data-bookmark-msg-id="${data.message_id}" title="Remove bookmark">&times;</button>
                            `;
                            const removeBtn = item.querySelector('.feature-item-remove');
                            if (removeBtn && typeof PlexiAPI !== 'undefined') {
                                removeBtn.addEventListener('click', async (e) => {
                                    e.stopPropagation();
                                    const res = await PlexiAPI.removeBookmark(removeBtn.dataset.bookmarkMsgId);
                                    if (!res.error) {
                                        item.remove();
                                        if (typeof showToast === 'function') showToast('Bookmark removed', 'success');
                                    } else if (typeof showToast === 'function') {
                                        showToast('Failed to remove bookmark', 'error');
                                    }
                                });
                            }
                            list.appendChild(item);
                        }
                    }
                }
                break;
            }

            case 'MESSAGE_BOOKMARK_REMOVE': {
                const bmModal2 = document.getElementById('bookmarks-modal');
                if (bmModal2 && !bmModal2.classList.contains('hidden')) {
                    const list2 = bmModal2.querySelector('#bookmarks-list');
                    if (list2) {
                        // Remove by message_id (bookmarks are keyed by message_id in the route)
                        const items = list2.querySelectorAll('.feature-item-remove');
                        items.forEach(btn => {
                            if (String(btn.dataset.bookmarkMsgId) === String(data.message_id)) {
                                btn.closest('.feature-list-item')?.remove();
                            }
                        });
                        // If list is now empty, show the empty state
                        if (list2.children.length === 0) {
                            list2.innerHTML = '<div class="feature-empty">No bookmarks yet. Right-click a message to bookmark it.</div>';
                        }
                    }
                }
                break;
            }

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

            case 'GUILD_EMOJIS_UPDATE':
                if (window.EmojiPicker && typeof window.EmojiPicker.updateServerEmojis === 'function') {
                    window.EmojiPicker.updateServerEmojis(data.guild_id, data.emojis);
                }
                break;

            case 'GUILD_STICKERS_UPDATE':
                if (window.StickerPicker && typeof window.StickerPicker.loadServerStickers === 'function') {
                    window.StickerPicker.currentServerId = null; // Force refresh
                    window.StickerPicker.loadServerStickers(data.guild_id);
                }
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

            case 'INTERACTION_CREATE':
                if (typeof BotInteractionHandler !== 'undefined') {
                    BotInteractionHandler.handleInteraction(data.d || data);
                }
                break;

            case 'INTERACTION_RESPONSE':
                if (typeof BotInteractionHandler !== 'undefined') {
                    BotInteractionHandler.handleResponse(data.d || data);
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

            // --- New gateway live-update events (routed to window.LiveUpdate) ---
            case 'USER_UPDATE':
            case 'MESSAGE_DELETE_BULK':
            case 'MESSAGE_REACTION_REMOVE_ALL':
            case 'CHANNEL_PINS_UPDATE':
            case 'GUILD_ROLE_CREATE':
            case 'GUILD_ROLE_UPDATE':
            case 'GUILD_ROLE_DELETE':
            case 'GUILD_BAN_ADD':
            case 'GUILD_BAN_REMOVE':
            case 'INVITE_CREATE':
            case 'INVITE_DELETE':
            case 'WEBHOOKS_UPDATE':
            case 'THREAD_CREATE':
            case 'THREAD_UPDATE':
            case 'THREAD_DELETE':
            case 'SECURITY_ALERT':
                if (window.LiveUpdate && typeof window.LiveUpdate.handleGateway === 'function') {
                    window.LiveUpdate.handleGateway(eventType, data);
                }
                break;

            default:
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
            const helpUrl = sanitizeUrl(`${apiBase}/docs/api/security-logout`);
            if (helpUrl) {
                helpLinkHtml = `
                    <div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--border-color); font-size: 0.9rem;">
                        <a href="${helpUrl}" target="_blank" rel="noopener noreferrer" style="color: var(--accent); text-decoration: none;">
                            Learn more about why you were logged out &rarr;
                        </a>
                    </div>
                `;
            }
        }

        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning">
                <div class="modal-header">
                    <h2>Security Precaution</h2>
                </div>
                <div class="modal-body">
                    <p>${escapeHtml(data.message || 'As a security precaution, you have been logged out of all devices.')}</p>
                    <p style="margin-top: 1rem;">Your session has been invalidated. You may log in again to resume access.</p>
                    ${helpLinkHtml}
                </div>
                <div class="modal-actions">
                    <button class="btn btn-primary" id="security-logout-login-btn" type="button">Go to Login</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#security-logout-login-btn')?.addEventListener('click', async () => {
            if (typeof clearCache === 'function') {
                await clearCache();
            }
            window.location.href = '/login?force_logout=1';
        });

        // Also clear local data
        localStorage.removeItem('plexichat-token');
        localStorage.removeItem('plexichat_token');
        localStorage.removeItem('plexichat_user');
        if (typeof PlexiAPI !== 'undefined') {
            PlexiAPI.token = null;
        }
    },

    handleServerStatus(data) {
        if (['shutting_down', 'maintenance', 'restarting'].includes(data.state)) {
            if (typeof showServerStatusNotice === 'function') {
                showServerStatusNotice(data);
            }
            showToast(data.message || 'Server is shutting down', 'warning');
        } else if (data.state === 'running' && typeof hideServerStatusNotice === 'function') {
            hideServerStatusNotice();
        }
    },

    startHeartbeat(interval) {
        this.stopHeartbeat();
        this._lastHeartbeatAckAt = Date.now();
        this.heartbeatInterval = setInterval(() => {
            // Zombie-socket detection: if no HEARTBEAT_ACK has arrived within
            // two intervals, the TCP connection is likely half-open. Force a
            // reconnect instead of silently dropping sends into a dead socket.
            const now = Date.now();
            if (this._lastHeartbeatAckAt && now - this._lastHeartbeatAckAt > interval * 2) {
                console.warn('No heartbeat ACK received - forcing reconnect');
                this.stopHeartbeat();
                this.reconnect();
                return;
            }
            this.send({ op: WS_OPCODES.HEARTBEAT, d: this.lastSequence });
        }, interval);
    },

    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    },

    /**
     * Fetch a short-lived, single-use gateway ticket from the server.
     * SECURITY: the long-lived bearer token never leaves the page for the
     * WebSocket handshake — a `wst.*` ticket is consumed on first use and
     * expires in seconds. Falls back to the bearer token (or the legacy
     * window variable) only when the ticket endpoint is unavailable.
     */
    async getGatewayToken() {
        try {
            if (typeof PlexiAPI !== 'undefined' && typeof PlexiAPI.request === 'function') {
                const result = await PlexiAPI.request('POST', '/auth/ws-ticket', null, false);
                if (result && !result.error && result.ticket) {
                    return result.ticket;
                }
            }
        } catch (e) {
            console.warn('WS ticket request failed, falling back to bearer token:', e);
        }
        return (typeof PlexiAPI !== 'undefined' && PlexiAPI.token) || window.PLEXICHAT_TOKEN || '';
    },

    async identify() {
        // Get a gateway ticket (or fall back to the bearer token set during
        // init from login/register/2FA).
        const token = await this.getGatewayToken();
        if (!token) {
            console.warn('No auth token available for WebSocket connection - attempting refresh');
            if (typeof PlexiAPI !== 'undefined') {
                if (typeof PlexiAPI.refreshToken === 'function') {
                    PlexiAPI.refreshToken().then((result) => {
                        if (result && !result.error && result.token) {
                            console.log('Token refreshed successfully, identifying...');
                            this.identify();
                        } else {
                            console.error('Token refresh failed - cannot connect WebSocket');
                        }
                    }).catch((e) => {
                        console.error('Token refresh failed - cannot connect WebSocket:', e);
                    });
                }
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

    async resume() {
        const token = await this.getGatewayToken();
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

    /**
     * Subscribe this connection to an artifact's real-time fabric.
     * @param {string|number} artifactId - Artifact id to subscribe to.
     * @param {number} [baseSeq=0] - Last op seq already applied; the server
     *   replays only ops newer than this (bounded catch-up).
     */
    subscribeArtifact(artifactId, baseSeq = 0) {
        if (artifactId == null) return;
        this.send({
            op: WS_OPCODES.ARTIFACT_SUBSCRIBE,
            d: { artifact_id: Number(artifactId), base_seq: Number(baseSeq) || 0 }
        });
    },

    /**
     * Unsubscribe this connection from an artifact's real-time fabric.
     * @param {string|number} artifactId - Artifact id to unsubscribe from.
     */
    unsubscribeArtifact(artifactId) {
        if (artifactId == null) return;
        this.send({
            op: WS_OPCODES.ARTIFACT_UNSUBSCRIBE,
            d: { artifact_id: Number(artifactId) }
        });
    },

    /**
     * Publish a real-time artifact op to subscribers via the gateway.
     * @param {string|number} artifactId - Target artifact id.
     * @param {string} opType - Op kind, e.g. "edit".
     * @param {object} data - Op payload (content, rev, language, ...).
     */
    sendArtifactOp(artifactId, opType, data) {
        if (artifactId == null || !opType) return;
        this.send({
            op: WS_OPCODES.ARTIFACT_OP,
            d: {
                artifact_id: Number(artifactId),
                op: Object.assign({ op_type: opType }, data || {})
            }
        });
    },

    /**
     * Subscribe this connection to a PlexiSum workbook's real-time fabric.
     * @param {string|number} workbookId - Workbook id to subscribe to.
     * @param {number} [baseRevision=0] - Last revision already applied locally.
     */
    subscribeSumWorkbook(workbookId, baseRevision = 0) {
        if (workbookId == null) return;
        this.send({
            op: WS_OPCODES.SUM_SUBSCRIBE,
            d: {
                workbook_id: Number(workbookId),
                base_revision: Math.max(0, Number(baseRevision) || 0)
            }
        });
    },

    /**
     * Unsubscribe this connection from a PlexiSum workbook's real-time fabric.
     * @param {string|number} workbookId - Workbook id to unsubscribe from.
     */
    unsubscribeSumWorkbook(workbookId) {
        if (workbookId == null) return;
        this.send({
            op: WS_OPCODES.SUM_UNSUBSCRIBE,
            d: { workbook_id: Number(workbookId) }
        });
    },

    /**
     * Publish a PlexiSum operation envelope to subscribers via the gateway.
     * The REST apply endpoint remains authoritative; this relays the applied
     * op so other subscribers can apply it locally.
     * @param {string|number} workbookId - Target workbook id.
     * @param {object} envelope - Applied operation envelope (operation_id,
     *   operation_type, sheet_id, base_revision, result_revision, cells).
     */
    sendSumOp(workbookId, envelope) {
        if (workbookId == null || !envelope || typeof envelope !== 'object') return;
        this.send({
            op: WS_OPCODES.SUM_OP,
            d: {
                workbook_id: Number(workbookId),
                op: envelope
            }
        });
    },

    onClose(event) {
        // Don't log or show errors if tab is hidden - this is expected behavior
        if (!this.isTabHidden) {
            console.log('WebSocket closed:', event.code, event.reason);
        }
        this.stopHeartbeat();

        // Artifact subscriptions are cleaned up server-side by the
        // ArtifactSubscriptionRegistry when it detects this connection drop.
        // No local cleanup is required.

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

        // Only show the certificate warning modal after several consecutive failures.
        // Firefox sometimes reports transient "can't establish connection" errors on
        // the initial attempt that subsequently auto-reconnect successfully.  Showing
        // a modal on the first failure is overly aggressive and confusing.
        if (
            this.url
            && this.url.startsWith('wss://')
            && AppState.wsReconnectAttempts >= 3
            && !this.isConnected()
            && !this._certWarningShown
        ) {
            this._certWarningShown = true;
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
        const docsUrl = sanitizeUrl(`${serverUrl}/docs`);
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning">
                <div class="modal-header">
                    <h2><i class="ph ph-warning"></i> Connection Issue</h2>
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
                    ${docsUrl ? `<a href="${docsUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open Server</a>` : ''}
                    <button class="btn btn-secondary" id="cert-warning-dismiss-btn" type="button">Dismiss</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#cert-warning-dismiss-btn')?.addEventListener('click', () => modal.remove());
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

// Expose to window for cross-chunk access (Vite ESM isolation)
window.WS_OPCODES = WS_OPCODES;
window.WebSocketManager = WebSocketManager;

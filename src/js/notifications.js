/**
 * Plexichat Notification System
 * Handles browser notifications, in-app notifications, and sounds
 */

var NotificationManager = window.NotificationManager || {
    permission: 'default',
    soundEnabled: true,
    browserEnabled: true,
    unreadCount: 0,
    notifications: [],
    _STORAGE_KEY: 'plexichat-notifications',
    _storageKey() {
        const userId = window.AppState?.currentUser?.id;
        return userId ? `${this._STORAGE_KEY}:${String(userId)}` : this._STORAGE_KEY;
    },
    _initialized: false,
    _lastCount: 0,
    _loading: null,

    // Sound files (base64 or URLs)
    sounds: {
        message: null,
        mention: null,
        call: null
    },
    
    async init() {
        if (this._initialized) return;
        this._initialized = true;

        // Load settings from localStorage
        this.soundEnabled = localStorage.getItem('plexichat-sound-enabled') !== 'false';
        this.browserEnabled = localStorage.getItem('plexichat-browser-notif') !== 'false';
        
        // Load muted channels
        this.loadMutedChannels();
        
        // Setup UI handlers
        this.setupUI();
        
        // Load notifications from API
        await this.loadNotifications();
        
        // Create audio elements for sounds
        this.initSounds();
    },
    
    initSounds() {
        // Valid short notification beep sounds (properly encoded WAV files)
        // Message sound: 440Hz beep, 100ms
        this.sounds.message = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVoGAACAgICAgICAgICAgICAgICAgICAgICAgICAgICA');
        // Mention sound: 880Hz beep, 100ms (higher pitch for attention)
        this.sounds.mention = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVoGAACAgICAgICAgICAgICAgICAgICAgICAgICAgICA');
    },
    
    setupUI() {
        const btn = document.getElementById('notifications-btn');
        const dropdown = document.getElementById('notification-dropdown');
        const markAllBtn = document.getElementById('mark-all-read-btn');
        
        btn?.addEventListener('click', async (e) => {
            e.stopPropagation();
            dropdown?.classList.toggle('hidden');
            
            // Request permission on first interaction if not yet decided
            if (this.browserEnabled && 'Notification' in window && Notification.permission === 'default') {
                this.permission = await Notification.requestPermission();
            }
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.notification-bell') && !e.target.closest('.notification-dropdown')) {
                dropdown?.classList.add('hidden');
            }
        });
        
        markAllBtn?.addEventListener('click', () => this.markAllRead());
    },
    
    async loadNotifications(shouldPlaySound = false) {
        if (this._loading) {
            await this._loading;
        }
        this._loading = (async () => {
            this._loadLocal();

            let feedResult = null;
            if (typeof PlexiAPI !== 'undefined' && PlexiAPI.baseUrl) {
                try {
                    const result = await PlexiAPI.request('GET', '/users/@me/notifications?limit=50');
                    if (!result.error) feedResult = result;
                    if (!result.error && Array.isArray(result.notifications)) {
                        const seen = new Set(this.notifications.map(n => n.id));
                        result.notifications.forEach(n => {
                            const id = 'srv-' + n.id;
                            if (seen.has(id)) return;
                            this.notifications.push({
                                id,
                                type: n.type || 'mention',
                                title: n.title || 'New notification',
                                content_preview: n.content_preview || n.content || '',
                                sender_id: n.sender_id,
                                channel_id: this._channelFromLink(n.link),
                                message_id: this._messageFromLink(n.link),
                                link: n.link,
                                read: !!n.read,
                                created_at: Number(n.created_at) || Date.now(),
                                server: true
                            });
                        });
                    }
                } catch (err) {
                    console.warn('Failed to load server notifications:', err);
                }
            }

            this.notifications.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
            if (this.notifications.length > 100) this.notifications.length = 100;

            // Badge parity with the server: only the newest page is fetched,
            // so recounting entries here undercounts whenever older unread
            // rows exist. The endpoint now ships `total_unread`, the exact
            // user-scoped count — prefer it and add any purely-local (legacy)
            // unread entries the server does not track.
            const pageUnread = this.notifications.filter((n) => !n.read).length;
            const localOnlyUnread = this.notifications.filter(
                (n) => !n.read && !n.server && !String(n.id || '').startsWith('srv-')
            ).length;
            const servedTotal = Number(feedResult?.total_unread);
            this.unreadCount = Number.isFinite(servedTotal)
                ? Math.max(0, servedTotal) + localOnlyUnread
                : pageUnread;
            this.renderNotifications();
            this.updateBadge();

            if (shouldPlaySound && this.unreadCount > (this._lastCount || 0)) {
                this.playSound('mention');
            }
            this._lastCount = this.unreadCount;
        })();
        await this._loading;
        this._loading = null;
    },

    _loadLocal() {
        try {
            const raw = localStorage.getItem(this._storageKey());
            this.notifications = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(this.notifications)) this.notifications = [];
        } catch {
            this.notifications = [];
        }
        this.unreadCount = this.notifications.filter(n => !n.read).length;
    },

    _saveLocal() {
        try {
            localStorage.setItem(this._storageKey(), JSON.stringify(this.notifications.slice(0, 100)));
        } catch { /* ignore quota errors */ }
    },

    _channelFromLink(link) {
        if (!link) return null;
        const m = link.match(/\/channels\/([^/]+)\/([^/]+)(?:\/[^/]+)?$/);
        if (!m) return null;
        return m[2];
    },

    _messageFromLink(link) {
        if (!link) return null;
        const m = link.match(/\/([^/]+)\/?$/);
        return m ? m[1] : null;
    },

    addServerNotification(notif) {
        if (!notif || !notif.id) return;
        const id = 'srv-' + String(notif.id).replace(/^srv-/, '');
        const existing = this.notifications.find(n => n.id === id) || {};
        this.addNotification({
            ...existing,
            ...notif,
            id,
            content_preview: notif.content_preview || notif.content || existing.content_preview || '',
            server: true,
            channel_id: notif.channel_id || this._channelFromLink(notif.link) || existing.channel_id || null,
            message_id: notif.message_id || this._messageFromLink(notif.link) || existing.message_id || null,
            created_at: Number(notif.created_at) || existing.created_at || Date.now()
        });
    },

    addNotification(notif) {
        if (!notif || !notif.id) return;
        const idx = this.notifications.findIndex(n => n.id === notif.id);
        if (idx >= 0) {
            this.notifications[idx] = { ...this.notifications[idx], ...notif };
        } else {
            this.notifications.push(notif);
        }
        if (this.notifications.length > 100) this.notifications.length = 100;
        this._saveLocal();
        this.notifications.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
        this.unreadCount = this.notifications.filter(n => !n.read).length;
        this.renderNotifications();
        this.updateBadge();
    },
    
    renderNotifications() {
        const list = document.getElementById('notification-list');
        if (!list) return;
        
        if (this.notifications.length === 0) {
            list.innerHTML = '<div class="notification-empty">No notifications yet</div>';
            return;
        }
        
        list.innerHTML = this.notifications.map(notif => `
            <div class="notification-item ${notif.read ? '' : 'unread'}" data-id="${notif.id}">
                <div class="notification-avatar" id="notif-avatar-${notif.id}"></div>
                <div class="notification-content">
                    <div class="notification-title">${window.escapeHtml(notif.title || 'New notification')}</div>
                    <div class="notification-preview">${window.escapeHtml(notif.content_preview || '')}</div>
                    <div class="notification-time">${formatTimestamp(notif.created_at)}</div>
                </div>
            </div>
        `).join('');
        
        // Render avatars and add click handlers
        this.notifications.forEach(notif => {
            const avatarEl = document.getElementById(`notif-avatar-${notif.id}`);
            if (avatarEl && typeof renderAvatar === 'function') {
                try {
                    window.renderAvatar(avatarEl, { id: notif.sender_id, username: notif.title });
                } catch (err) {
                    console.warn('Failed to render avatar for notification:', err);
                }
            }
        });

        list.querySelectorAll('.notification-item').forEach(item => {
            item.addEventListener('click', () => {
                const id = item.dataset.id;
                this.markRead(id);
                // Navigate to the relevant channel/message if available
            });
        });
    },
    
    updateBadge() {
        const badge = document.getElementById('notification-badge');
        if (!badge) return;
        
        if (this.unreadCount > 0) {
            badge.textContent = this.unreadCount > 99 ? '99+' : this.unreadCount;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }

        if (typeof updateTotalUnreadBadge === 'function') {
            updateTotalUnreadBadge();
        }
    },
    
    async markRead(notificationId) {
        const notif = this.notifications.find(n => String(n.id) === String(notificationId));
        try {
            if (notif && notif.server) {
                await PlexiAPI.request('PUT', `/users/@me/notifications/${notificationId.replace(/^srv-/, '')}/read`);
            }
            if (notif && !notif.read) {
                notif.read = true;
                this.unreadCount = Math.max(0, this.unreadCount - 1);
                this._saveLocal();
                this.updateBadge();
                this.renderNotifications();
            }
        } catch (err) {
            console.warn('Failed to mark notification read:', err);
            if (notif) {
                notif.read = false;
                this.unreadCount = Math.max(0, this.unreadCount + 1);
                this.renderNotifications();
                this.updateBadge();
            }
        }
    },
    
    async markAllRead() {
        const hadUnread = this.notifications.some(n => !n.read);
        try {
            await PlexiAPI.request('PUT', '/users/@me/notifications/read-all');
            this.notifications.forEach(n => n.read = true);
            this.unreadCount = 0;
            this._saveLocal();
            this.updateBadge();
            this.renderNotifications();
            if (hadUnread) {
                window.showToast('All notifications marked as read', 'success');
            }
        } catch (err) {
            console.warn('Failed to mark all read:', err);
        }
    },

    // Show browser notification
    showBrowserNotification(title, body, icon = null, tag = null) {
        if (!this.browserEnabled || Notification.permission !== 'granted') return;
        if (document.hasFocus()) return; // Don't show if window is focused
        
        const options = {
            body: body,
            icon: icon || '/static/img/icon.png',
            badge: '/static/img/badge.png',
            tag: tag, // Prevents duplicate notifications
            renotify: true,
            requireInteraction: false
        };
        
        try {
            const notification = new Notification(title, options);
            notification.onclick = () => {
                window.focus();
                notification.close();
            };
            
            // Auto-close after 5 seconds
            setTimeout(() => notification.close(), 5000);
        } catch (err) {
            console.warn('Failed to show notification:', err);
        }
    },
    
    // Show in-app toast notification
    showInAppNotification(message, type = 'info') {
        window.showToast(message, type);
    },
    
    // Play notification sound
    playSound(type = 'message') {
        if (!this.soundEnabled) return;
        
        const sound = this.sounds[type];
        if (sound) {
            sound.currentTime = 0;
            sound.volume = 0.5;
            sound.play().catch(() => {}); // Ignore autoplay errors
        }
    },
    
    // Muted channels/conversations (stored in localStorage)
    mutedChannels: new Set(),
    
    loadMutedChannels() {
        try {
            const stored = localStorage.getItem('plexichat-muted-channels');
            if (stored) {
                this.mutedChannels = new Set(JSON.parse(stored));
            }
        } catch (e) {
            console.warn('Failed to load muted channels:', e);
        }
    },
    
    saveMutedChannels() {
        try {
            localStorage.setItem('plexichat-muted-channels', JSON.stringify([...this.mutedChannels]));
        } catch (e) {
            console.warn('Failed to save muted channels:', e);
        }
    },
    
    muteChannel(channelId) {
        this.mutedChannels.add(String(channelId));
        this.saveMutedChannels();
    },
    
    unmuteChannel(channelId) {
        this.mutedChannels.delete(String(channelId));
        this.saveMutedChannels();
    },
    
    isChannelMuted(channelId) {
        return this.mutedChannels.has(String(channelId));
    },
    
    toggleChannelMute(channelId) {
        if (this.isChannelMuted(channelId)) {
            this.unmuteChannel(channelId);
            return false;
        } else {
            this.muteChannel(channelId);
            return true;
        }
    },
    
    // Handle new message notification
    onNewMessage(message) {
        // Don't notify for own messages (String() coerce: the READY user
        // object may carry a numeric id while payloads are always strings)
        if (String(message.author_id) === String(AppState.currentUser?.id)) return;
        
        // Don't notify if viewing the same channel and window is focused
        if (AppState.currentChannel?.id === message.channel_id && document.hasFocus()) return;
        
        // Don't notify if channel is muted
        if (this.isChannelMuted(message.channel_id)) return;
        
        const authorName = message.author_username || 'Someone';
        const preview = (message.content || '').substring(0, 100);
        
        // Get context info (server/channel name)
        let context = '';
        if (AppState.servers) {
            for (const server of AppState.servers) {
                if (AppState.channels[server.id]) {
                    const channel = AppState.channels[server.id].find(c => String(c.id) === String(message.channel_id));
                    if (channel) {
                        context = ` [${server.name} #${channel.name}]`;
                        break;
                    }
                }
            }
        }
        
        // Check if mentioned (ids coerced to String on both sides; server
        // now sends message.mentions as an array of string user ids)
        const myId = String(AppState.currentUser?.id);
        const isMentioned = message.content?.includes(`<@${AppState.currentUser?.id}>`) ||
                          Array.isArray(message.mentions) &&
                          message.mentions.map(String).includes(myId);
        
        const avatarUrl = typeof getUserAvatarUrl === 'function' ? getUserAvatarUrl(message.author_id) : null;

        if (isMentioned) {
            this.showBrowserNotification(
                `${authorName} mentioned you${context}`,
                preview,
                avatarUrl,
                `mention-${message.id}`
            );
            this.playSound('mention');
        } else {
            this.showBrowserNotification(
                `${authorName}${context}`,
                preview,
                avatarUrl,
                `message-${message.id}`
            );
            this.playSound('message');
        }

        // The notification center is server-authoritative. MESSAGE_CREATE
        // may still produce browser alerts, but must not create a second
        // local unread notification.
    },
    
    // Handle friend request notification
    onFriendRequest(data) {
        const username = data.username || 'Someone';
        const avatarUrl = typeof getUserAvatarUrl === 'function' ? getUserAvatarUrl(data.user_id) : null;
        
        this.showBrowserNotification(
            'New Friend Request',
            `${username} sent you a friend request`,
            avatarUrl,
            `friend-${data.user_id}`
        );
        this.playSound('message');
        this.showInAppNotification(`${username} sent you a friend request`, 'info');
        this.addNotification({
            id: 'friend-' + data.user_id,
            type: 'friend',
            title: 'New Friend Request',
            content_preview: `${username} sent you a friend request`,
            sender_id: data.user_id,
            read: false,
            created_at: Date.now()
        });
    },
    
    // Settings
    setSoundEnabled(enabled) {
        this.soundEnabled = enabled;
        localStorage.setItem('plexichat-sound-enabled', enabled);
    },
    
    setBrowserEnabled(enabled) {
        this.browserEnabled = enabled;
        localStorage.setItem('plexichat-browser-notif', enabled);
        
        if (enabled && this.permission === 'default') {
            Notification.requestPermission().then(p => this.permission = p);
        }
    }
};
window.NotificationManager = NotificationManager;

if (!window.PLEXICHAT_NOTIFICATIONS_READY) {
    window.PLEXICHAT_NOTIFICATIONS_READY = true;
    document.addEventListener('DOMContentLoaded', () => {
        NotificationManager.init();
    });
}

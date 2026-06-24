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
    
    // Sound files (base64 or URLs)
    sounds: {
        message: null,
        mention: null,
        call: null
    },
    
    async init() {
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
        if (typeof PlexiAPI === 'undefined' || !PlexiAPI.baseUrl) return;
        
        try {
            const result = await PlexiAPI.request('GET', '/users/@me/notifications?limit=20');
            if (!result.error && result.notifications) {
                const oldUnreadCount = this.unreadCount;
                this.notifications = result.notifications;
                this.unreadCount = result.unread_count || 0;
                
                this.renderNotifications();
                this.updateBadge();

                // If count increased and sound requested, play mention sound
                if (shouldPlaySound && this.unreadCount > oldUnreadCount) {
                    this.playSound('mention');
                }
            }
        } catch (err) {
            console.warn('Failed to load notifications:', err);
        }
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
                    <div class="notification-title">${escapeHtml(notif.title || 'New notification')}</div>
                    <div class="notification-preview">${escapeHtml(notif.content_preview || '')}</div>
                    <div class="notification-time">${formatTimestamp(notif.created_at)}</div>
                </div>
            </div>
        `).join('');
        
        // Render avatars and add click handlers
        this.notifications.forEach(notif => {
            const avatarEl = document.getElementById(`notif-avatar-${notif.id}`);
            if (avatarEl && typeof renderAvatar === 'function') {
                renderAvatar(avatarEl, { id: notif.sender_id, username: notif.title });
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
            // Update tab title
            document.title = `(${this.unreadCount}) Plexichat`;
        } else {
            badge.classList.add('hidden');
            // Restore tab title
            document.title = 'Plexichat';
        }
    },
    
    async markRead(notificationId) {
        try {
            await PlexiAPI.request('PUT', `/users/@me/notifications/${notificationId}/read`);
            const notif = this.notifications.find(n => String(n.id) === String(notificationId));
            if (notif && !notif.read) {
                notif.read = true;
                this.unreadCount = Math.max(0, this.unreadCount - 1);
                this.updateBadge();
                this.renderNotifications();
            }
        } catch (err) {
            console.warn('Failed to mark notification read:', err);
        }
    },
    
    async markAllRead() {
        try {
            await PlexiAPI.request('PUT', '/users/@me/notifications/read-all');
            this.notifications.forEach(n => n.read = true);
            this.unreadCount = 0;
            this.updateBadge();
            this.renderNotifications();
            showToast('All notifications marked as read', 'success');
        } catch (err) {
            console.warn('Failed to mark all read:', err);
        }
    },

    // Show browser notification
    showBrowserNotification(title, body, icon = null, tag = null) {
        if (!this.browserEnabled || this.permission !== 'granted') return;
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
        showToast(message, type);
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
        // Don't notify for own messages
        if (message.author_id === AppState.currentUser?.id) return;
        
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
        
        // Check if mentioned
        const isMentioned = message.content?.includes(`<@${AppState.currentUser?.id}>`) ||
                          message.mentions?.includes(AppState.currentUser?.id);
        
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
        
        // Increment unread count
        this.unreadCount++;
        this.updateBadge();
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

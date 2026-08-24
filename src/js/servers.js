/**
 * Plexichat Server Management
 */

function escapeCssSelector(value) {
    const stringValue = String(value ?? '');
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(stringValue);
    }
    return stringValue
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
}

/**
 * Generate QR code for invite link using external API
 * @param {string} inviteCode - The invite code to encode
 */
function generateInviteQRCode(inviteCode) {
    const qrContainer = document.getElementById('invite-qr-code');
    if (!qrContainer) return;
    
    // Build the full invite URL
    const baseUrl = window.location.origin;
    const inviteUrl = `${baseUrl}/invite/${inviteCode}`;
    
    // Use QR Server API to generate QR code
    const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=150x150&data=${encodeURIComponent(inviteUrl)}`;
    
    qrContainer.innerHTML = `
        <img src="${sanitizeUrl(qrApiUrl)}" alt="Invite QR Code" class="qr-code-image" loading="lazy">
        <p class="qr-code-hint">Scan with your phone to join</p>
    `;
}

/**
 * QR Code Scanner for joining servers
 */
const ServerQRScanner = {
    stream: null,
    scanning: false,
    animationFrame: null,
    
    async start() {
        const video = document.getElementById('server-qr-scanner-video');
        const statusEl = document.getElementById('server-qr-scanner-status');
        const errorEl = document.getElementById('server-qr-scanner-error');
        const startBtn = document.getElementById('start-server-qr-scanner');
        const stopBtn = document.getElementById('stop-server-qr-scanner');
        
        if (!video || this.scanning) return;
        
        errorEl.textContent = '';
        statusEl.innerHTML = '<span class="status-text">Starting camera...</span>';
        
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' }
            });
            
            video.srcObject = this.stream;
            await video.play();
            
            this.scanning = true;
            startBtn?.classList.add('hidden');
            stopBtn?.classList.remove('hidden');
            statusEl.innerHTML = '<span class="status-text">Point camera at a server invite QR code</span>';
            
            this.scan();
        } catch (err) {
            console.error('Camera access error:', err);
            errorEl.textContent = 'Could not access camera. Please allow camera permissions.';
            statusEl.innerHTML = '<span class="status-text">Camera access denied</span>';
            statusEl.classList.add('error');
        }
    },
    
    stop() {
        const video = document.getElementById('server-qr-scanner-video');
        const statusEl = document.getElementById('server-qr-scanner-status');
        const startBtn = document.getElementById('start-server-qr-scanner');
        const stopBtn = document.getElementById('stop-server-qr-scanner');
        
        this.scanning = false;
        
        if (this.animationFrame) {
            cancelAnimationFrame(this.animationFrame);
            this.animationFrame = null;
        }
        
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        
        if (video) {
            video.srcObject = null;
        }
        
        startBtn?.classList.remove('hidden');
        stopBtn?.classList.add('hidden');
        statusEl?.classList.remove('success', 'error');
        if (statusEl) {
            statusEl.innerHTML = '<span class="status-text">Click to start camera</span>';
        }
    },
    
    scan() {
        if (!this.scanning) return;
        
        const video = document.getElementById('server-qr-scanner-video');
        if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
            return;
        }
        
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        
        if (typeof jsQR !== 'undefined') {
            const code = jsQR(imageData.data, imageData.width, imageData.height);
            if (code) {
                this.handleQRCode(code.data);
                return;
            }
        } else if ('BarcodeDetector' in window) {
            this.scanWithBarcodeDetector(video);
            return;
        }
        
        this.animationFrame = requestAnimationFrame(() => this.scan());
    },
    
    async scanWithBarcodeDetector(video) {
        try {
            const detector = new BarcodeDetector({ formats: ['qr_code'] });
            const codes = await detector.detect(video);
            
            if (codes.length > 0) {
                this.handleQRCode(codes[0].rawValue);
                return;
            }
        } catch (err) {
            console.warn('BarcodeDetector error:', err);
        }
        
        if (this.scanning) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
        }
    },
    
    handleQRCode(data) {
        const statusEl = document.getElementById('server-qr-scanner-status');
        const errorEl = document.getElementById('server-qr-scanner-error');
        
        console.log('Server QR Code detected:', data);
        
        // Check if it's a valid invite URL
        const inviteMatch = data.match(/\/invite\/([a-zA-Z0-9]+)/);
        if (inviteMatch) {
            const inviteCode = inviteMatch[1];
            
            statusEl.innerHTML = '<span class="status-text"><i class="ph ph-check"></i> QR Code detected! Joining server...</span>';
            statusEl.classList.add('success');
            
            this.stop();
            
            joinServer(inviteCode).then((result) => {
                if (result) {
                    closeModal('join-server-modal');
                }
            });
        } else {
            errorEl.textContent = 'Invalid QR code. Please scan a Plexichat server invite QR code.';
            statusEl.classList.add('error');
            
            setTimeout(() => {
                errorEl.textContent = '';
                statusEl.classList.remove('error');
                if (this.scanning) {
                    this.animationFrame = requestAnimationFrame(() => this.scan());
                }
            }, 2000);
        }
    }
};

/**
 * Initialize server join modal tabs
 */
function initServerJoinTabs() {
    const tabs = document.querySelectorAll('.server-join-tab');
    const tabContents = document.querySelectorAll('.server-join-tab-content');
    
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            
            tab.classList.add('active');
            const tabId = tab.dataset.tab;
            
            if (tabId === 'code') {
                document.getElementById('server-code-tab')?.classList.add('active');
                ServerQRScanner.stop();
            } else if (tabId === 'scan') {
                document.getElementById('server-scan-tab')?.classList.add('active');
            }
        });
    });
    
    // Initialize QR scanner buttons
    document.getElementById('start-server-qr-scanner')?.addEventListener('click', () => ServerQRScanner.start());
    document.getElementById('stop-server-qr-scanner')?.addEventListener('click', () => ServerQRScanner.stop());
}

// Stop scanner when modal is closed
document.addEventListener('click', (e) => {
    if (e.target.matches('[data-close]') || e.target.matches('.modal-overlay')) {
        ServerQRScanner.stop();
    }
});

// Initialize tabs when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    initServerJoinTabs();
});

async function loadServers() {
    // Load from cache first for instant UI if not already populated
    if (AppState.servers.length === 0) {
        const cached = await getCachedServers();
        if (cached.length > 0) {
            AppState.servers = cached;
            renderServerList();
        }
    }
    
    // Fetch from API
    const result = await PlexiAPI.getServers();
    console.log('[loadServers] API result:', result);
    
    if (result.error) {
        console.error('[loadServers] Error:', result.error);
        // With no cached servers to fall back on, surface the failure to the
        // bootstrap gate instead of letting the shell hang on "Loading".
        if (AppState.servers.length === 0) {
            showToast('Failed to load servers', 'error');
            throw new Error(
                result.error.message || 'Failed to load servers'
            );
        }
        return;
    }
    
    // Always update and render when we get valid data from API
    const servers = Array.isArray(result) ? result : [];
    console.log('[loadServers] Servers count:', servers.length);
    AppState.servers = servers;
    await cacheServers(AppState.servers);
    renderServerList();
}

// Server activity tracking
const serverActivity = new Map();
const webhookSecretCache = new Map();

/**
 * Check if the current user has a permission in a server
 * @param {string} serverId - Server ID
 * @param {string} permission - Permission name (e.g. 'server.manage')
 * @returns {boolean}
 */
function hasPermission(serverId, permission) {
    if (!serverId) return false;
    
    // Server owner always has all permissions
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    if (server && String(server.owner_id) === String(AppState.currentUser?.id)) {
        return true;
    }
    
    const perms = AppState.permissions?.[serverId];
    if (!perms) return false;
    
    // Administrator bypass
    if (perms['administrator']) return true;
    
    // Direct match
    if (perms[permission]) return true;
    
    // Wildcard match
    const parts = permission.split('.');
    if (parts.length > 1) {
        if (perms[`${parts[0]}.*`]) return true;
    }
    
    return !!perms['*'];
}

async function renderServerList() {
    const list = document.getElementById('server-list');
    if (!list) {
        console.error('[renderServerList] server-list element not found!');
        return;
    }
    
    // Ensure Home button exists
    let homeItem = list.querySelector('.server-item.home');
    if (!homeItem) {
        homeItem = document.createElement('div');
        homeItem.className = 'server-item home' + (AppState.currentServer === null ? ' active' : '');
        homeItem.dataset.server = 'home';
        homeItem.title = 'Home - Direct Messages & Friends';
        homeItem.innerHTML = '<i class="ph ph-house"></i>';
        homeItem.onclick = () => selectServer('home');
        list.prepend(homeItem);
    } else {
        // Update active state
        if (AppState.currentServer === null) homeItem.classList.add('active');
        else homeItem.classList.remove('active');
    }

    // Ensure Divider exists
    let divider = list.querySelector('.server-divider');
    if (!divider) {
        divider = document.createElement('div');
        divider.className = 'server-divider';
        if (homeItem.nextSibling) {
            list.insertBefore(divider, homeItem.nextSibling);
        } else {
            list.appendChild(divider);
        }
    }

    // Reconcile Servers
    const existingItems = Array.from(list.querySelectorAll('.server-item[data-server-id]'));
    const existingMap = new Map(existingItems.map(el => [el.dataset.serverId, el]));
    
    // Keep track of current order to handle reordering if needed (though servers usually don't move much)
    let lastNode = divider;

    AppState.servers.forEach(server => {
        const serverId = String(server.id);
        let item = existingMap.get(serverId);
        
        if (!item) {
            item = document.createElement('div');
            item.className = 'server-item';
            item.dataset.serverId = serverId;
            item.addEventListener('click', () => selectServer(server.id));
            item.addEventListener('contextmenu', (e) => showServerContextMenu(e, server));
            
            // Initial icon setup
            updateServerIcon(item, server);
        } else {
            existingMap.delete(serverId); // Mark as visited
        }
        
        // Update properties
        item.title = server.name;
        
        if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
            item.classList.add('active');
            serverActivity.delete(serverId);
            item.classList.remove('has-activity');
            item.querySelector('.activity-dot')?.remove();
        } else {
            item.classList.remove('active');
            if (serverActivity.has(serverId)) {
                if (!item.classList.contains('has-activity')) {
                    item.classList.add('has-activity');
                    const dot = document.createElement('div');
                    dot.className = 'activity-dot';
                    item.appendChild(dot);
                }
            } else {
                item.classList.remove('has-activity');
                item.querySelector('.activity-dot')?.remove();
            }
        }

        // Ensure correct order in DOM
        if (item.previousSibling !== lastNode) {
            // If it's not where it should be, move it
            if (lastNode.nextSibling) {
                list.insertBefore(item, lastNode.nextSibling);
            } else {
                list.appendChild(item);
            }
        }
        lastNode = item;
    });

    // Remove any remaining items (servers that were deleted/left)
    existingMap.forEach(el => el.remove());
}

function updateServerIcon(item, server) {
    if (server.icon_url) {
        const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(server.id) : null;
        if (serverIconUrl) {
            // Check if already set to avoid flickering
            const currentBg = item.style.backgroundImage;
            if (!currentBg || !currentBg.includes(serverIconUrl)) {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    item.style.backgroundImage = `url(${serverIconUrl})`;
                    item.style.backgroundSize = 'cover';
                    item.style.backgroundPosition = 'center';
                    item.textContent = '';
                    item.classList.add('has-icon');
                };
                img.onerror = () => {
                    item.textContent = server.name.charAt(0).toUpperCase();
                    item.classList.remove('has-icon');
                    item.style.backgroundImage = '';
                };
                img.src = serverIconUrl;
            }
        }
    } else {
        item.textContent = server.name.charAt(0).toUpperCase();
        item.classList.remove('has-icon');
        item.style.backgroundImage = '';
    }
}

async function selectServer(serverId, autoSelectDefault = true) {
    console.log('[selectServer] Selecting server:', serverId);
    document.querySelectorAll('.server-item').forEach(el => el.classList.remove('active'));
    
    // Hide server settings button by default
    const serverSettingsBtn = document.getElementById('server-settings-btn');
    
    // Get channel header buttons
    const addDmBtn = document.getElementById('add-dm-btn');
    const channelMenuBtn = document.getElementById('channel-header-menu-btn');
    const mobileMembersBtn = document.getElementById('mobile-members-btn');
    const contentSubtitle = document.getElementById('content-subtitle');
    
    // Clear all typing state when switching servers
    if (typeof clearAllTypingState === 'function') {
        clearAllTypingState();
    }
    
    if (serverId === 'home') {
        // If we are already on the home screen, a second click should
        // close any open chat and return to the welcome/home page rather
        // than re-opening the most recent DM (see #home-double-click).
        if (AppState.currentServer === null && !autoSelectDefault) {
            AppState.currentChannel = null;
            document.querySelector('.server-item.home')?.classList.add('active');
            document.getElementById('channel-header').querySelector('h2').textContent = 'Direct Messages';
            document.getElementById('members-sidebar')?.classList.add('hidden');
            mobileMembersBtn?.classList.add('hidden');
            serverSettingsBtn?.classList.add('hidden');
            addDmBtn?.classList.remove('hidden');
            channelMenuBtn?.classList.add('hidden');
            document.getElementById('content-title').textContent = 'Welcome';
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
            history.pushState({ server: 'home' }, '', '/app');
            window.MobileManager?.updateActiveNav?.();
            return;
        }
        AppState.currentServer = null;
        AppState.currentChannel = null;
        document.querySelector('.server-item.home')?.classList.add('active');
        document.getElementById('channel-header').querySelector('h2').textContent = 'Direct Messages';
        document.getElementById('members-sidebar')?.classList.add('hidden');
        mobileMembersBtn?.classList.add('hidden');
        // Hide server settings button when at home
        serverSettingsBtn?.classList.add('hidden');
        // Show add DM button, hide server menu button
        addDmBtn?.classList.remove('hidden');
        channelMenuBtn?.classList.add('hidden');

        if (!autoSelectDefault) {
            document.getElementById('content-title').textContent = 'Welcome';
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        }
        
        // Update URL
        history.pushState({ server: 'home' }, '', '/app');
        try {
            await loadFriendsList();
        } catch (error) {
            console.warn('[selectServer] Failed to load friends list for home view:', error);
        }

        // If autoSelectDefault is true, try to restore last DM (ONLY DMs)
        if (autoSelectDefault && typeof autoOpenLastChat === 'function') {
            await autoOpenLastChat(true);
        } else if (autoSelectDefault) {
            document.getElementById('content-title').textContent = 'Welcome';
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        }

        window.MobileManager?.updateActiveNav?.();
        
        return;
    }
    
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    if (!server) {
        console.warn('[selectServer] Server not found:', serverId);
        return;
    }
    
    AppState.currentServer = server;
    // Clear current channel when switching servers to avoid showing old DM
    AppState.currentChannel = null;
    document.querySelector(`[data-server-id="${escapeCssSelector(serverId)}"]`)?.classList.add('active');
    
    const header = document.getElementById('channel-header');
    if (header) {
        const h2 = header.querySelector('h2');
        if (h2) h2.textContent = server.name;
    }
    
    document.getElementById('members-sidebar')?.classList.remove('hidden');
    mobileMembersBtn?.classList.remove('hidden');
    if (contentSubtitle) contentSubtitle.textContent = server.description || '';
    const membersSubtitle = document.getElementById('members-sidebar-subtitle');
    if (membersSubtitle) membersSubtitle.textContent = '';
    const updateServerManagementControls = () => {
        const canManage = String(server.owner_id) === String(AppState.currentUser?.id) || 
                          hasPermission(serverId, 'server.manage') ||
                          hasPermission(serverId, 'administrator');
        if (serverSettingsBtn) {
            serverSettingsBtn.classList.toggle('hidden', !canManage);
        }
    };
    
    // Start parallel data fetching
    const dataPromises = [
        PlexiAPI.getMyPermissions(serverId).then(perms => {
            if (!perms.error) {
                AppState.permissions = AppState.permissions || {};
                AppState.permissions[serverId] = perms;
                updateServerManagementControls();
            }
        }),
        loadChannels(serverId, autoSelectDefault),
        loadMembers(serverId)
    ];
    
    updateServerManagementControls();
    
    // Hide add DM button, show server menu button
    addDmBtn?.classList.add('hidden');
    channelMenuBtn?.classList.remove('hidden');
    
    // Update URL
    history.pushState({ server: serverId }, '', `/app/servers/${serverId}`);
    
    await Promise.all(dataPromises);
    window.MobileManager?.updateActiveNav?.();
    
    if (!autoSelectDefault) return;

    // Auto-select the default channel for this server
    const channels = AppState.channels[serverId] || [];
    if (channels.length > 0) {
        // First try to find the server's configured default channel
        let defaultChannel = null;
        if (server.default_channel_id) {
            defaultChannel = channels.find(c => String(c.id) === String(server.default_channel_id) && ['text', 'announcement'].includes(c.channel_type));
        }
        // If no default configured, find a channel named "general"
        if (!defaultChannel) {
            defaultChannel = channels.find(c => c.name.toLowerCase() === 'general' && ['text', 'announcement'].includes(c.channel_type));
        }
        // If still no match, just pick the first text-like channel
        if (!defaultChannel) {
            defaultChannel = channels.find(c => ['text', 'announcement'].includes(c.channel_type));
        }
        // Select the channel if found
        if (defaultChannel) {
            await selectChannel(defaultChannel.id);
        }
    }
}

async function loadChannels(serverId, autoSelect = true) {
    const list = document.getElementById('channel-list');
    const cached = await getCachedChannels(serverId);
    if (cached.length > 0) {
        AppState.channels[serverId] = cached;
        renderChannelList(serverId);
    } else {
        // Show skeleton while loading
        if (list && typeof renderSkeletonChannels === 'function') {
            list.innerHTML = renderSkeletonChannels(5);
        }
    }
    
    const result = await PlexiAPI.getServerChannels(serverId);
    if (result.error) {
        showToast('Failed to load channels: ' + result.error.message, 'error');
        if (list) {
            list.innerHTML = `<div class="loading">Failed to load channels</div>`;
        }
        return;
    }
    
    AppState.channels[serverId] = Array.isArray(result) ? result : [];
    await cacheChannels(serverId, AppState.channels[serverId]);
    renderChannelList(serverId);
    
    if (autoSelect && AppState.channels[serverId].length > 0 && !AppState.currentChannel) {
        const textChannel = AppState.channels[serverId].find(c => ['text', 'announcement'].includes(c.channel_type));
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
        <span>Channels</span>
        <button class="add-channel-btn" title="Create Channel">
            <i class="ph ph-plus"></i>
        </button>
    `;
    addChannelBtn.querySelector('.add-channel-btn').addEventListener('click', () => {
        if (typeof window.openCreateChannelModal === 'function') {
            window.openCreateChannelModal();
        } else {
            openModal('create-channel-modal');
        }
    });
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
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    item.setAttribute('aria-label', `${channel.channel_type} channel ${channel.name}`);
    
    const isVoice = channel.channel_type === 'voice' || channel.channel_type === 'stage';
    const icon = isVoice 
        ? '<i class="ph ph-speaker-high"></i>'
        : '<i class="ph ph-hash"></i>';
    
    const unreadCount = AppState.unreadCounts[channel.id] || 0;
    const badgeHtml = unreadCount > 0 
        ? `<span class="unread-count-badge">${unreadCount > 99 ? '99+' : unreadCount}</span>` 
        : '';
    
    item.innerHTML = `${icon}<span>${escapeHtml(channel.name)}</span>${badgeHtml}`;
    
    if (AppState.currentChannel?.id === channel.id) {
        item.classList.add('active');
        item.setAttribute('aria-current', 'page');
    }
    const closeMobilePanels = () => {
        if (window.MobileManager?.isMobile) {
            window.MobileManager.closeAllSidebars?.();
        }
    };
    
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
                closeMobilePanels();
            } else {
                showToast('Voice module not loaded', 'error');
            }
        });
    } else {
        item.addEventListener('click', () => {
            selectChannel(channel.id);
            closeMobilePanels();
        });
    }
    item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            item.click();
        }
    });
    
    item.addEventListener('contextmenu', (e) => showChannelContextMenu(e, channel));
    
    // Prefetch messages on hover for immediate channel switching
    if (!isVoice) {
        item.addEventListener('mouseenter', () => {
            if (AppState.currentChannel?.id === channel.id) return;
            if (AppState.messages[channel.id]?.length > 0) return;
            _queuePrefetch([channel.id]);
        });
    }
    
    return item;
}

// Eager prefetch queue: loads recent channels in background, 1 at a time
const PREFETCH_QUEUE = [];
let _prefetchRunning = false;

async function _runPrefetchQueue() {
    if (_prefetchRunning) return;
    _prefetchRunning = true;
    while (PREFETCH_QUEUE.length > 0) {
        const cid = PREFETCH_QUEUE.shift();
        if (window._lastSelectedChannel && String(cid) === String(window._lastSelectedChannel)) continue;
        if (AppState.messages[cid]?.length > 0) continue;
        // Delegate to MessageState so the IndexedDB cache + freshness are warmed,
        // enabling instant render-from-cache on click.
        if (typeof MessageState !== 'undefined' && typeof MessageState.prefetchMessages === 'function') {
            try { await MessageState.prefetchMessages(cid); } catch { /* non-fatal */ }
        } else {
            try {
                const result = await PlexiAPI.getMessages(cid, 50);
                if (Array.isArray(result) && result.length > 0) {
                    result.sort((a, b) => a.created_at - b.created_at);
                    AppState.messages[cid] = result;
                }
            } catch { /* non-fatal */ }
        }
        await new Promise(r => { setTimeout(r, 300); });
    }
    _prefetchRunning = false;
}

function _queuePrefetch(channelIds) {
    for (const cid of channelIds) {
        if (!PREFETCH_QUEUE.includes(cid)) PREFETCH_QUEUE.push(cid);
    }
    _runPrefetchQueue();
}

async function selectChannel(channelId) {
    window._lastSelectedChannel = channelId;
    console.log('[selectChannel] Selecting channel:', channelId);
    document.querySelectorAll('.channel-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`[data-channel-id="${escapeCssSelector(channelId)}"]`)?.classList.add('active');
    
    const serverId = AppState.currentServer?.id;
    const channel = serverId ? AppState.channels[serverId]?.find(c => String(c.id) === String(channelId)) : null;
    
    // Clear typing state for previous channel and stop our own typing
    const prevChannelId = AppState.currentChannel?.id;
    if (prevChannelId && String(prevChannelId) !== String(channelId)) {
        if (typeof clearTypingStateForChannel === 'function') {
            clearTypingStateForChannel(prevChannelId);
        }
        if (typeof stopTypingIndicator === 'function') {
            stopTypingIndicator();
        }
    }
    
    const oldChannelId = AppState.currentChannel?.id;
    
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

    // Update message input status (check for timeout)
    updateMessageInputStatus();

    // Update focus on server for notification suppression (debounced)
    // ONLY if channel actually changed
    if (typeof PlexiAPI !== 'undefined' && AppState.currentChannel && String(oldChannelId) !== String(AppState.currentChannel.id)) {
        const focusData = {
            channel_id: String(AppState.currentChannel.id),
            server_id: String(AppState.currentServer?.id || 0)
        };
        // Use debounced sync helper
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('_focused_channel', JSON.stringify(focusData), 500);
        } else {
            PlexiAPI.setSetting('_focused_channel', JSON.stringify(focusData)).catch(() => {});
        }
    }
    
    // Track last DM for auto-open feature
    const channelType = AppState.currentChannel.channel_type;
    const serverIdForChannel = AppState.currentChannel.server_id;
    // CRITICAL: isDM must be true for any non-server channel to enable restoration
    const isDM = channelType === 'dm' || channelType === 'group_dm' || channelType === 'notes' || !serverIdForChannel || serverIdForChannel === '0';
    
    // Manage 'Set as startup' button
    const startupBtn = document.getElementById('set-startup-dm-btn');
    if (startupBtn) {
        if (isDM) {
            startupBtn.classList.remove('hidden');
            // Highlight if already set as startup
            const currentStartupId = localStorage.getItem('plexichat-fixed-dm-id');
            const currentBehavior = localStorage.getItem('plexichat-default-dm-behavior');
            if (currentBehavior === 'fixed' && String(currentStartupId) === String(channelId)) {
                startupBtn.classList.add('active');
                startupBtn.title = 'Current startup conversation';
            } else {
                startupBtn.classList.remove('active');
                startupBtn.title = 'Set as startup conversation';
            }
        } else {
            startupBtn.classList.add('hidden');
        }
    }

    if (isDM) {
        console.log('[selectChannel] Updating last_dm_id:', channelId);
        localStorage.setItem('plexichat-last-dm', String(channelId));
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('last_dm_id', String(channelId));
        }
    }

    // Always store absolute last active channel regardless of type
    // This is used for universal restoration - UPDATE ON EVERY VIEW
    console.log('[selectChannel] Updating last_channel_id:', channelId);
    localStorage.setItem('plexichat-last-channel-id', String(channelId));
    if (typeof syncSettingToCloud === 'function') {
        syncSettingToCloud('last_channel_id', String(channelId));
    }
    
    // Set title based on channel type
    const contentTitle = document.getElementById('content-title');
    const contentSubtitle = document.getElementById('content-subtitle');
    const mobileMembersBtn = document.getElementById('mobile-members-btn');
    if (contentTitle) {
        if (channelType === 'notes') {
            contentTitle.textContent = 'Personal Notes';
            if (contentSubtitle) contentSubtitle.textContent = 'Your private notes and reminders.';
            mobileMembersBtn?.classList.add('hidden');
                } else if (isDM) {
                    // For DMs, use the recipient's name from the channel object
                    // Use the newly populated recipient field from backend if available
                    const recipient = AppState.currentChannel.recipient || 
                                    (AppState.currentChannel.participants?.find(p => String(p.id || p.user_id) !== String(AppState.currentUser?.id)));
                    
                    // Fallback to name (which we just fixed on backend to be the username)
                    let displayName = recipient?.username || AppState.currentChannel.name || 'Direct Message';
                    
                    // Sanity check: if displayName is still just a long ID string or a path, fallback
                    const isID = /^\d+$/.test(displayName) && displayName.length > 15;
                    const isPath = typeof displayName === 'string' && (displayName.includes('/') || displayName.includes('\\') || displayName.includes('.py'));
                    
                    if (isID || isPath) {
                        if (recipient?.username) {
                            displayName = recipient.username;
                        } else {
                            displayName = 'Direct Message';
                        }
                    }
                    
                    // Set the final title
                    if (displayName === 'Direct Message') {
                        contentTitle.textContent = displayName;
                    } else {
                        contentTitle.textContent = '@' + displayName;
                    }
                    if (contentSubtitle) contentSubtitle.textContent = 'Private conversation';
                    mobileMembersBtn?.classList.add('hidden');
                }
         else {
            contentTitle.textContent = '#' + AppState.currentChannel.name;
            if (contentSubtitle) contentSubtitle.textContent = AppState.currentServer?.name || 'Server channel';
            mobileMembersBtn?.classList.remove('hidden');
        }
    }
    
    document.getElementById('welcome-screen')?.classList.add('hidden');
    document.getElementById('messages-list')?.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.remove('hidden');
    
    // Update URL
    if (serverId) {
        history.pushState({ server: serverId, channel: channelId }, '', `/app/servers/${serverId}/channels/${channelId}`);
    } else if (isDM) {
        history.pushState({ server: 'home', channel: channelId }, '', `/app/dms/${channelId}`);
    }
    
    // Track recent DMs for eager prefetching
    if (isDM) {
        let recent = JSON.parse(localStorage.getItem('plexichat-recent-dms') || '[]');
        recent = [channelId, ...recent.filter(id => String(id) !== String(channelId))].slice(0, 20);
        localStorage.setItem('plexichat-recent-dms', JSON.stringify(recent));
    }

    // Load immediately so cached/prefetched channels paint instantly (no debounce).
    // loadMessages paints from the in-memory/IndexedDB cache first, then revalidates.
    loadMessages(channelId);
    // Eagerly prefetch the 5 most recent DMs in the background, debounced across
    // rapid switches so we don't queue prefetches for channels we skip past.
    if (window._selectChannelTimer) clearTimeout(window._selectChannelTimer);
    window._selectChannelTimer = setTimeout(() => {
        window._selectChannelTimer = null;
        const recentDMs = JSON.parse(localStorage.getItem('plexichat-recent-dms') || '[]');
        const toPrefetch = recentDMs
            .filter(id => String(id) !== String(channelId))
            .slice(0, 5);
        _queuePrefetch(toPrefetch);
    }, 300);
    window.MobileManager?.updateActiveNav?.();

    // Keep the artifacts pane in sync with the active scope. Only refresh when
    // the pane is open to avoid unnecessary API traffic.
    if (typeof ArtifactsPane !== 'undefined' && ArtifactsPane.isOpen && ArtifactsPane.isOpen()) {
        ArtifactsPane.refresh();
    }

    // Mark messages as read when channel is selected (only for text channels, not voice)
    const channelTypeForAck = AppState.currentChannel?.channel_type;
    if (channelTypeForAck !== 'voice' && channelTypeForAck !== 'stage' && document.hasFocus()) {
        PlexiAPI.acknowledgeMessages(channelId).catch(err => {
            console.warn('Failed to acknowledge messages:', err);
        });
    }
}

function showServerContextMenu(e, server) {
    e.preventDefault();
    showServerMenu(e.clientX, e.clientY, server);
}

/**
 * Show server header dropdown menu (from channel header button)
 */
function showServerHeaderMenu(e, server) {
    e.stopPropagation();
    const anchor = e.currentTarget || e.target;
    const rect = anchor.getBoundingClientRect();
    showServerMenu(rect.left, rect.bottom + 4, server);
}

/**
 * Show Home (DMs) header menu
 */
function showHomeHeaderMenu(e) {
    e.stopPropagation();
    const anchor = e.currentTarget || e.target;
    const rect = anchor.getBoundingClientRect();
    showHomeMenu(rect.left, rect.bottom + 4);
}

/**
 * Show home menu at specified position
 */
function showHomeMenu(x, y) {
    const items = [
        { label: 'Add Friend', action: 'add-friend', handler: () => openModal('add-friend-modal') },
        { label: 'Create DM', action: 'create-dm', handler: () => openModal('add-friend-modal') },
        { separator: true },
        { label: 'Friends List', action: 'friends', handler: () => {
            selectServer('home');
            autoOpenLastChat(true);
        }},
        { label: 'User Settings', action: 'settings', handler: () => window.location.href = '/settings' }
    ];
    
    ContextMenu.show(x, y, items);
}

/**
 * Update message input area based on user timeout status
 */
function updateMessageInputStatus() {
    const input = document.getElementById('message-input');
    const container = document.getElementById('message-input-container');
    if (!input || !container) return;

    // Reset status
    input.disabled = false;
    if (AppState.currentChannel) {
        const isDM = AppState.currentChannel.channel_type === 'dm';
        input.placeholder = isDM
            ? `Message ${AppState.currentChannel.name}`
            : `Message #${AppState.currentChannel.name}`;
    } else {
        input.placeholder = 'Select a channel';
    }
    container.classList.remove('timed-out');
    const existingNotice = container.querySelector('.timeout-notice');
    if (existingNotice) existingNotice.remove();

    if (!AppState.currentServer) return;

    const serverId = AppState.currentServer.id;
    const members = AppState.members[serverId] || [];
    const myId = String(AppState.currentUser?.id);
    const myMember = members.find(m => String(m.user_id) === myId);

    if (myMember && myMember.timeout_until) {
        const now = Date.now();
        if (myMember.timeout_until > now) {
            // User is timed out
            input.disabled = true;
            const remaining = Math.ceil((myMember.timeout_until - now) / 1000);
            const minutes = Math.floor(remaining / 60);
            const seconds = remaining % 60;
            const timeStr = minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
            
            input.placeholder = `You are timed out for another ${timeStr}`;
            container.classList.add('timed-out');

            const notice = document.createElement('div');
            notice.className = 'timeout-notice';
            const reasonStr = myMember.timeout_reason ? ` Reason: ${myMember.timeout_reason}` : '';
            notice.textContent = `You have been temporarily restricted from sending messages.${reasonStr}`;
            container.insertBefore(notice, input);

            // Re-check after 1 second or when timeout expires
            setTimeout(updateMessageInputStatus, 1000);
        }
    }
}

/**
 * Show server menu at specified position
 */
function showServerMenu(x, y, server) {
    if (!server) {
        console.warn('[showServerMenu] Missing server context');
        return;
    }

    const serverObj = typeof server === 'object'
        ? server
        : AppState.servers.find(s => String(s.id) === String(server));
    if (!serverObj) {
        console.warn('[showServerMenu] Could not resolve server object:', server);
        return;
    }

    const isOwner = String(serverObj.owner_id) === String(AppState.currentUser?.id);
    const isAdmin =
        isOwner ||
        hasPermission(serverObj.id, 'server.manage') ||
        hasPermission(serverObj.id, 'administrator');
    
    const items = [
        { label: 'Invite People', action: 'invite', handler: () => createServerInvite(serverObj.id) },
    ];
    
    // Admin-only options
    if (isAdmin) {
        items.push({ separator: true });
        items.push({ label: 'Server Settings', action: 'settings', handler: () => openServerSettings(serverObj) });
        items.push({ label: 'Create Channel', action: 'create-channel', handler: () => openModal('create-channel-modal') });
    }
    
    // Non-admin: Show server profile option
    if (!isAdmin) {
        items.push({ separator: true });
        items.push({ label: 'Server Profile', action: 'profile', handler: () => openServerProfile(serverObj) });
    }
    
    items.push({ separator: true });
    items.push({ label: 'Mark All as Read', action: 'mark-all-read', handler: () => {
        PlexiAPI.markAllServerRead(serverObj.id).then(result => {
            if (result.channels_marked > 0) {
                // Refresh unread counts
                PlexiAPI.getAllUnreadCounts().then(res => {
                    if (!res.error && res.unread_counts) {
                        AppState.unreadCounts = res.unread_counts;
                        updateUnreadUI();
                    }
                });
                if (typeof showToast === 'function') showToast(`Marked ${result.channels_marked} channels as read`, 'success');
            }
        }).catch(err => console.warn('Failed to mark all read:', err));
    }});

    items.push({ separator: true });
    
    if (isOwner) {
        items.push({ label: 'Delete Server', action: 'delete', danger: true, handler: () => deleteServer(serverObj.id) });
    } else {
        items.push({ label: 'Leave Server', action: 'leave', danger: true, handler: () => leaveServer(serverObj.id) });
    }
    
    ContextMenu.show(x, y, items);
}

/**
 * Open server profile modal (for non-admins to see their profile in this server)
 */
function openServerProfile() {
    const currentUserId = AppState.currentUser?.id;
    if (!currentUserId) {
        showToast('Unable to open profile: user not loaded', 'error');
        return;
    }

    // Reuse the existing shared profile modal flow.
    if (typeof showUserProfile === 'function') {
        showUserProfile(currentUserId);
        return;
    }

    showToast('Profile viewer is unavailable right now', 'error');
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
    
    const result = await PlexiAPI.leaveServer(serverId);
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
    
    // Default: 7 days expiry (604800 seconds), unlimited uses
    const maxAge = parseInt(document.getElementById('invite-max-age')?.value || '604800');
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
        inviteLink.value = result.code ? `${window.location.origin}/invite/${result.code}` : '';
    }
    
    // Generate QR code for the invite
    generateInviteQRCode(result.code);
    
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

    showElementLoading(list, 'Loading friends...');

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
            avatarEl.style.backgroundImage = `url(${getAuthenticatedMediaUrl(friend.avatar_url)})`;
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
    // Get server info
    const server = AppState.servers.find(s => s.id === serverId);
    const serverName = server?.name || 'a server';
    const memberCount = server?.member_count || 0;
    const description = server?.description || '';
    
    // Get a text channel to create invite for
    const channels = AppState.channels[serverId] || [];
    const textChannel = channels.find(c => c.channel_type === 'text');
    
    if (!textChannel) {
        showToast('No text channel available for invite', 'error');
        return;
    }
    
    // Create a single-use invite specifically for this user (max_uses=1, expires in 7 days)
    const inviteResult = await PlexiAPI.createInvite(textChannel.id, 604800, 1);
    if (inviteResult.error) {
        showToast('Failed to create invite: ' + inviteResult.error.message, 'error');
        return;
    }
    const inviteCode = inviteResult.code;
    
    // Create or get DM channel
    const dmResult = await PlexiAPI.createDM(userId);
    if (dmResult.error) {
        showToast('Failed to send invite: ' + dmResult.error.message, 'error');
        return;
    }
    
    // Build server icon URL for embed thumbnail
    const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(serverId) : null;
    
    // Create a rich embed for the invite
    const inviteEmbed = {
        type: 'server_invite',
        title: `You've been invited to join ${serverName}`,
        description: description ? description.substring(0, 200) : 'Click the button below to join this server!',
        color: 0x5865f2, // Discord-like blurple
        fields: [
            { name: 'Members', value: `${memberCount}`, inline: true }
        ],
        footer: { text: 'Server Invite' },
        timestamp: new Date().toISOString(),
        // Custom fields for invite handling
        invite_code: inviteCode,
        server_id: serverId,
        server_name: serverName
    };
    
    // Add thumbnail if server has an icon
    if (serverIconUrl) {
        inviteEmbed.thumbnail = { url: serverIconUrl };
    }
    
    // Build invite link
    const baseUrl = window.location.origin;
    const inviteLink = `${baseUrl}/invite/${inviteCode}`;
    
    // Send message with embed and a clickable link for fallback
    const msgResult = await PlexiAPI.sendMessage(
        dmResult.id, 
        `You've been invited to join **${serverName}**!\nClick here to join: ${inviteLink}`,
        null, // no reply
        null, // no attachments
        [inviteEmbed]
    );
    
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
            <div class="modal-content modal-large modal-fullscreen">
                <div class="server-settings-layout">
                    <aside class="server-settings-sidebar">
                        <div class="server-settings-header">
                            <h3 id="settings-server-name">Server Settings</h3>
                        </div>
                        <nav class="server-settings-nav">
                            <button class="settings-tab active" data-tab="overview" title="General server settings">Overview</button>
                            <button class="settings-tab" data-tab="channels" title="Channel settings">Channels</button>
                            <button class="settings-tab" data-tab="roles" title="Manage server roles">Roles</button>
                            <button class="settings-tab" data-tab="emoji" title="Manage custom emoji">Emoji</button>
                            <button class="settings-tab" data-tab="stickers" title="Manage stickers">Stickers</button>
                            <button class="settings-tab" data-tab="invites" title="View and manage invites">Invites</button><button class="settings-tab" data-tab="webhooks" title="Manage incoming webhooks">Webhooks</button>
<button class="settings-tab" data-tab="bots" title="Manage bots and applications">Bots</button>
<button class="settings-tab" data-tab="automod" title="Automatic moderation">AutoMod</button>
                            <button class="settings-tab" data-tab="moderation" title="Moderation settings">Moderation</button>
                            <button class="settings-tab" data-tab="audit-log" title="View server audit log">Audit Log</button>
                            <button class="settings-tab" data-tab="onboarding" title="Set up onboarding for new members">Onboarding</button>
                            <div class="settings-divider"></div>
                            <button class="settings-tab danger" data-tab="delete" title="Delete this server">Delete Server</button>
                        </nav>
                        <button class="close-settings-btn" data-close title="Close settings">
                            <i class="ph ph-x"></i>
                            ESC
                        </button>
                    </aside>
                    <main class="server-settings-main">
                        <div class="settings-panel active" id="panel-overview">
                            <h2>Server Overview</h2>
                            <form id="server-settings-form">
                                <div class="settings-card">
                                    <div class="form-group">
                                        <label for="edit-server-name">Server Name</label>
                                        <input type="text" id="edit-server-name" required minlength="2" maxlength="100" title="The name of your server">
                                    </div>
                                    <div class="form-group">
                                        <label for="edit-server-description">Description</label>
                                        <textarea id="edit-server-description" maxlength="1000" placeholder="What's your server about?" title="A brief description of your server"></textarea>
                                    </div>
                                    <div class="form-row">
                                        <div class="form-group">
                                            <label for="edit-server-verification">Verification Level</label>
                                            <select id="edit-server-verification" class="form-select">
                                                <option value="0">None</option>
                                                <option value="1">Low (Verified Email)</option>
                                                <option value="2">Medium (Registered > 5m)</option>
                                                <option value="3">High (Member > 10m)</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label for="edit-server-notifications">Default Notifications</label>
                                            <select id="edit-server-notifications" class="form-select">
                                                <option value="0">All Messages</option>
                                                <option value="1">Mentions Only</option>
                                                <option value="2">Nothing</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div class="form-group mt-md">
                                        <label for="edit-server-max-reactions">Max Reactions per Message</label>
                                        <input type="number" id="edit-server-max-reactions" class="form-input" min="1" max="100" title="Maximum number of unique emoji reactions allowed on a single message">
                                        <p class="settings-hint">Maximum number of unique emoji reactions allowed on a single message (1-100).</p>
                                    </div>
                                </div>
                                <div class="settings-card">
                                    <h3>Server Icon</h3>
                                    <div class="server-icon-upload">
                                        <div class="server-icon-preview" id="server-icon-preview"></div>
                                        <input type="file" id="server-icon-input" accept="image/*" hidden>
                                        <button type="button" class="btn btn-secondary" id="change-server-icon-btn" title="Upload a new server icon">Change Icon</button>
                                    </div>
                                </div>
                                <div class="error-message" id="server-settings-error"></div>
                                <div class="form-actions">
                                    <button type="submit" class="btn btn-primary">Save Changes</button>
                                </div>
                            </form>
                        </div>
                        <div class="settings-panel" id="panel-channels">
                            <h2>Channel Settings</h2>
                            <p class="settings-description">Configure default channels and channel behavior.</p>
                            <div class="settings-card">
                                <h3>Default Channel</h3>
                                <p class="settings-hint">The channel new members see when they join.</p>
                                <div class="form-group">
                                    <select id="default-channel-select" class="form-select">
                                        <option value="">Loading channels...</option>
                                    </select>
                                </div>
                            </div>
                            <div class="settings-card">
                                <h3>System Messages Channel</h3>
                                <p class="settings-hint">Where system messages like welcome messages are sent.</p>
                                <div class="form-group">
                                    <select id="system-channel-select" class="form-select">
                                        <option value="">None</option>
                                    </select>
                                </div>
                            </div>
                            <div class="form-actions">
                                <button type="button" class="btn btn-primary" id="save-channel-settings-btn">Save Channel Settings</button>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-roles">
                            <h2>Roles</h2>
                            <p class="settings-description">Roles define permissions and can be assigned to members.</p>
                            <div class="roles-header">
                                <button class="btn btn-primary" id="create-role-btn" title="Create a new role">Create Role</button>
                            </div>
                            <div class="roles-list" id="roles-list"></div>
                        </div>
                        <div class="settings-panel" id="panel-emoji">
                            <h2>Custom Emoji</h2>
                            <p class="settings-description">Upload and manage custom emoji for your server.</p>
                            <div class="emoji-upload-section">
                                <input type="file" id="emoji-upload-input" accept="image/png,image/gif,image/jpeg,image/webp" hidden multiple>
                                <button class="btn btn-primary" id="upload-emoji-btn">
                                    <i class="ph ph-plus"></i>
                                    Upload Emoji
                                </button>
                                <span class="emoji-limit-hint" id="emoji-limit-hint">0 / 50 slots used</span>
                            </div>
                            <div class="emoji-list" id="server-emoji-list">
                                ${renderMenuLoading('Loading emoji...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-stickers">
                            <h2>Stickers</h2>
                            <p class="settings-description">Upload and manage stickers for your server.</p>
                            <div class="emoji-upload-section">
                                <input type="file" id="sticker-upload-input" accept="image/png,image/apng,application/json" hidden multiple>
                                <button class="btn btn-primary" id="upload-sticker-btn">
                                    <i class="ph ph-plus"></i>
                                    Upload Sticker
                                </button>
                                <span class="emoji-limit-hint" id="sticker-limit-hint">0 / 50 slots used</span>
                            </div>
                            <div class="emoji-list" id="server-sticker-list">
                                ${renderMenuLoading('Loading stickers...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-invites">
                            <h2>Invites</h2>
                            <p class="settings-description">Manage active invites to your server.</p>
                            <div class="invites-list" id="server-invites-list">
                                ${renderMenuLoading('Loading invites...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-webhooks">
                            <h2>Webhooks</h2>
                            <p class="settings-description">Create, manage, and test incoming webhooks for channels in this server.</p>

                            <div class="settings-card">
                                <h3>Create Webhook</h3>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label for="webhook-channel-select">Channel</label>
                                        <select id="webhook-channel-select" class="form-select">
                                            <option value="">Select a channel...</option>
                                        </select>
                                    </div>
                                    <div class="form-group">
                                        <label for="webhook-name-input">Name</label>
                                        <input id="webhook-name-input" type="text" maxlength="80" class="form-input" placeholder="Build Bot">
                                    </div>
                                </div>
                                <div class="form-group">
                                    <label for="webhook-avatar-input">Avatar URL (optional)</label>
                                    <input id="webhook-avatar-input" type="url" class="form-input" placeholder="https://example.com/avatar.png">
                                </div>
                                <div class="form-actions">
                                    <button type="button" class="btn btn-primary" id="create-webhook-btn">Create Webhook</button>
                                </div>
                                <div id="webhook-create-result" class="settings-hint"></div>
                            </div>

                            <div class="settings-card">
                                <h3>Existing Webhooks</h3>
                                <div id="server-webhooks-list" class="webhooks-list">
                                    ${renderMenuLoading('Loading webhooks...')}
                                </div>
                            </div>

                            <div class="settings-card">
                                <h3>Test Execute</h3>
                                <p class="settings-hint">Use a webhook ID and token to send a test message.</p>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label for="webhook-test-id">Webhook ID</label>
                                        <input id="webhook-test-id" type="text" class="form-input" placeholder="123456789012345678">
                                    </div>
                                    <div class="form-group">
                                        <label for="webhook-test-token">Webhook Token</label>
                                        <input id="webhook-test-token" type="text" class="form-input" placeholder="webhook.123... or secret">
                                    </div>
                                </div>
                                <div class="form-group">
                                    <label for="webhook-test-content">Message Content</label>
                                    <input id="webhook-test-content" type="text" class="form-input" maxlength="2000" placeholder="Hello from webhook test">
                                </div>
                                <div class="form-actions">
                                    <button type="button" class="btn btn-secondary" id="send-webhook-test-btn">Send Test Message</button>
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-bots">
                            <h2>Bots</h2>
                            <p class="settings-description">Manage bots and applications approved for this server.</p>

                            <div class="settings-card">
                                <h3>Approved Bots</h3>
                                <div id="server-bots-list" class="bots-list">
                                    ${renderMenuLoading('Loading bots...')}
                                </div>
                            </div>

                            <div class="settings-card">
                                <h3>Request a Bot</h3>
                                <p class="settings-hint">Request an admin to approve a new bot for this server.</p>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label for="bot-request-app-select">Application</label>
                                        <select id="bot-request-app-select" class="form-select">
                                            <option value="">Select an application...</option>
                                        </select>
                                    </div>
                                    <div class="form-group">
                                        <label for="bot-request-reason">Reason (optional)</label>
                                        <input id="bot-request-reason" type="text" class="form-input" maxlength="500" placeholder="Why should this bot be added?">
                                    </div>
                                </div>
                                <div class="form-actions">
                                    <button type="button" class="btn btn-primary" id="request-bot-btn">Request Bot</button>
                                </div>
                                <div id="bot-request-result" class="settings-hint"></div>
                            </div>

                            <div class="settings-card">
                                <h3>Pending Requests</h3>
                                <div id="server-bot-requests-list" class="bots-list">
                                    <div class="empty-state">No pending requests.</div>
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-automod">
                            <h2>AutoMod</h2>
                            <p class="settings-description">Automatically moderate content in your server with configurable filters, spam detection, and AI moderation.</p>
                            
                            <div class="automod-header">
                                <button class="btn btn-primary" id="create-automod-rule-btn">Add Rule</button>
                            </div>

                            <div class="settings-card">
                                <h3>Active Rules</h3>
                                <div class="automod-rules-list" id="automod-rules-list">
                                    ${renderMenuLoading('Loading rules...')}
                                </div>
                            </div>

                            <div id="automod-editor-section" class="hidden">
                                <div class="settings-divider"></div>
                                <h3 id="automod-editor-title">Create Rule</h3>
                                <div class="settings-card">
                                    <div class="form-group">
                                        <label for="automod-rule-name">Rule Name</label>
                                        <input type="text" id="automod-rule-name" placeholder="e.g., Slur Filter" class="form-input">
                                    </div>
                                    <div class="form-row">
                                        <div class="form-group">
                                            <label for="automod-rule-type">Rule Type</label>
                                            <select id="automod-rule-type" class="form-select">
                                                <option value="keyword">Keyword Filter</option>
                                                <option value="regex">Regex Filter (Safe)</option>
                                                <option value="message_spam">Message Spam</option>
                                                <option value="mention_spam">Mention Spam</option>
                                                <option value="invite_links">Invite Links</option>
                                                <option value="external_links">External Links</option>
                                                <option value="caps_percentage">Caps Percentage</option>
                                                <option value="mass_emoji">Mass Emoji</option>
                                                <option value="repeated_chars">Repeated Characters</option>
                                                <option value="ai_moderation">AI Moderation</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-rule-priority">Priority</label>
                                            <input type="number" id="automod-rule-priority" value="0" class="form-input">
                                        </div>
                                    </div>
                                    
                                    <div id="automod-config-keyword" class="automod-config-sub">
                                        <div class="form-group">
                                            <label for="automod-keywords">Keywords (comma separated)</label>
                                            <textarea id="automod-keywords" rows="3" class="form-input" placeholder="spam, ad, badword"></textarea>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-keyword-case"> Case Sensitive
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-keyword-whole" checked> Whole Word
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-regex" class="automod-config-sub hidden">
                                        <div class="form-group">
                                            <label for="automod-regex">Regex Patterns (one per line)</label>
                                            <textarea id="automod-regex" rows="3" class="form-input" placeholder="n[i1l]g..."></textarea>
                                            <p class="settings-hint">Using google-re2: Safe from ReDoS attacks.</p>
                                            <button type="button" class="btn btn-secondary btn-sm" style="margin-top: 5px;" id="open-regex-builder-btn">Regex Tester</button>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-regex-case"> Case Sensitive
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-regex-multiline"> Multiline
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-message-spam" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-spam-max-messages">Max Messages</label>
                                                <input type="number" id="automod-spam-max-messages" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-spam-window-seconds">Window Seconds</label>
                                                <input type="number" id="automod-spam-window-seconds" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-spam-duplicate-threshold">Duplicate Threshold</label>
                                                <input type="number" id="automod-spam-duplicate-threshold" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-spam-similarity-threshold">Similarity Threshold</label>
                                                <input type="number" id="automod-spam-similarity-threshold" class="form-input" min="0" max="1" step="0.01">
                                            </div>
                                        </div>
                                    </div>

                                    <div id="automod-config-mention-spam" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-mention-max-users">Max User Mentions</label>
                                                <input type="number" id="automod-mention-max-users" class="form-input" min="0">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-mention-max-roles">Max Role Mentions</label>
                                                <input type="number" id="automod-mention-max-roles" class="form-input" min="0">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-mention-max-total">Max Total Mentions</label>
                                                <input type="number" id="automod-mention-max-total" class="form-input" min="0">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-mention-block-everyone"> Block @everyone/@here
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-mention-unique-only"> Count Unique Only
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-invite-links" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-invite-block-all"> Block All Invites
                                            </label>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-invite-allowed-codes">Allowed Codes (comma separated)</label>
                                            <input type="text" id="automod-invite-allowed-codes" class="form-input" placeholder="abc123, def456">
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-invite-code-length">Code Length</label>
                                                <input type="number" id="automod-invite-code-length" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-invite-pattern">Custom Regex Pattern</label>
                                                <input type="text" id="automod-invite-pattern" class="form-input" placeholder="\\b([a-zA-Z0-9]{8})\\b">
                                            </div>
                                        </div>
                                    </div>

                                    <div id="automod-config-external-links" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-external-mode">Mode</label>
                                                <select id="automod-external-mode" class="form-select">
                                                    <option value="blacklist">Blacklist</option>
                                                    <option value="whitelist">Whitelist</option>
                                                </select>
                                            </div>
                                            <div class="form-group">
                                                <label class="checkbox-label" style="margin-top: 28px;">
                                                    <input type="checkbox" id="automod-external-block-all"> Block All Links
                                                </label>
                                            </div>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-external-whitelist">Whitelist Domains (comma separated)</label>
                                            <input type="text" id="automod-external-whitelist" class="form-input" placeholder="example.com, trusted.site">
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-external-blacklist">Blacklist Domains (comma separated)</label>
                                            <input type="text" id="automod-external-blacklist" class="form-input" placeholder="spam.com, bad.site">
                                        </div>
                                    </div>

                                    <div id="automod-config-caps" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-caps-max-percentage">Max Percentage</label>
                                                <input type="number" id="automod-caps-max-percentage" class="form-input" min="0" max="100" step="0.1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-caps-min-length">Min Length</label>
                                                <input type="number" id="automod-caps-min-length" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-caps-ignore-commands"> Ignore Commands
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-emoji" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-emoji-max-count">Max Emoji</label>
                                                <input type="number" id="automod-emoji-max-count" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-emoji-max-percentage">Max Percentage</label>
                                                <input type="number" id="automod-emoji-max-percentage" class="form-input" min="0" max="100" step="0.1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-emoji-min-length">Min Length</label>
                                                <input type="number" id="automod-emoji-min-length" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-emoji-count-custom"> Count Custom Emoji
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-emoji-count-unicode"> Count Unicode Emoji
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-repeated" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-repeated-max-repeats">Max Repeats</label>
                                                <input type="number" id="automod-repeated-max-repeats" class="form-input" min="2">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-repeated-min-occurrences">Min Occurrences</label>
                                                <input type="number" id="automod-repeated-min-occurrences" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-repeated-ignore-whitespace"> Ignore Whitespace
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-repeated-ignore-numbers"> Ignore Numbers
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-ai" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-ai-backend">AI Backend</label>
                                                <select id="automod-ai-backend" class="form-select">
                                                    <option value="shieldstral">Shieldstral</option>
                                                    <option value="openai">OpenAI</option>
                                                    <option value="perspective">Perspective</option>
                                                    <option value="custom">Custom</option>
                                                </select>
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-ai-score-threshold">Score Threshold</label>
                                                <input type="number" id="automod-ai-score-threshold" class="form-input" min="0" max="1" step="0.01">
                                            </div>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-ai-categories">Categories (comma separated)</label>
                                            <input type="text" id="automod-ai-categories" class="form-input" placeholder="hate, violence, sexual">
                                        </div>
                                    </div>

                                    <div class="form-group" style="margin-top: 15px;">
                                        <label for="automod-rule-severity">Severity</label>
                                        <select id="automod-rule-severity" class="form-select">
                                            <option value="low">Low</option>
                                            <option value="medium" selected>Medium</option>
                                            <option value="high">High</option>
                                            <option value="critical">Critical</option>
                                        </select>
                                    </div>

                                    <div class="form-group">
                                        <label for="automod-applied-roles">Applied Roles</label>
                                        <div id="automod-applied-roles-list" class="checkbox-group role-selector-list">
                                            <!-- Dynamically populated -->
                                        </div>
                                        <p class="settings-hint">Select which roles this rule applies to. If none selected, applies to everyone (including owners/admins unless exempt).</p>
                                    </div>

                                    <div class="form-group">
                                        <label>Actions</label>
                                        <div class="checkbox-group">
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="delete_message" checked> Delete Message</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="alert_moderators" checked> Alert Moderators</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="timeout_user" id="automod-action-timeout-check"> Timeout User</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="kick_user"> Kick User</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="ban_user"> Ban User</label>
                                        </div>
                                    </div>

                                    <div id="automod-timeout-config" class="settings-card sub-card hidden" style="margin-top: 10px; background: var(--bg-tertiary);">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-timeout-duration">Duration (seconds)</label>
                                                <input type="number" id="automod-timeout-duration" class="form-input" value="300" min="60">
                                                <p class="settings-hint">Default: 5 minutes (300s)</p>
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-timeout-reason">Timeout Reason</label>
                                                <input type="text" id="automod-timeout-reason" class="form-input" placeholder="e.g., Spamming">
                                            </div>
                                        </div>
                                    </div>

                                    <div class="form-row">
                                        <label class="checkbox-label">
                                            <input type="checkbox" id="automod-rule-enabled" checked> Rule Enabled
                                        </label>
                                        <label class="checkbox-label">
                                            <input type="checkbox" id="automod-rule-check-all"> Continue checking after match
                                        </label>
                                    </div>

                                    <div class="form-actions">
                                        <button type="button" class="btn btn-secondary" id="cancel-automod-rule-btn">Cancel</button>
                                        <button type="button" class="btn btn-primary" id="save-automod-rule-btn">Save Rule</button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="settings-panel" id="panel-moderation">
                            <h2>Moderation</h2>
                            <div class="settings-card">
                                <h3>Banned Users</h3>
                                <p class="settings-description">View and manage banned users.</p>
                                <div class="bans-list" id="bans-list">
                                    ${renderMenuLoading('Loading bans...')}
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-audit-log">
                            <h2>Audit Log</h2>
                            <p class="settings-description">View recent actions taken in your server.</p>
                            <div class="audit-log-list" id="audit-log-list">
                                ${renderMenuLoading('Loading audit log...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-onboarding">
                            <h2>Onboarding</h2>
                            <p class="settings-description">Set up onboarding steps for new members joining your server.</p>
                            <div id="onboarding-panel-content">
                                <div class="settings-card">
                                    <h3>Quick Setup</h3>
                                    <p class="settings-hint">Choose a preset to quickly configure onboarding for your server type.</p>
                                    <div id="onboarding-presets-container" class="feature-presets-grid"></div>
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-delete">
                            <h2>Delete Server</h2>
                            <div class="danger-zone">
                                <p>Deleting a server is permanent and cannot be undone. All channels, messages, and data will be lost.</p>
                                <button class="btn btn-danger" id="confirm-delete-server-btn" title="Permanently delete this server">Delete Server</button>
                            </div>
                        </div>
                    </main>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Setup event handlers
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.classList.add('hidden'));
        });
        
        // ESC key to close
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
            }
        });
        
        // Tab switching
        modal.querySelectorAll('.settings-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                modal.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
                modal.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                document.getElementById(`panel-${tab.dataset.tab}`).classList.add('active');
                
                const serverId = modal.dataset.serverId;
                if (tab.dataset.tab === 'channels') {
                    loadChannelSettings(serverId);
                } else if (tab.dataset.tab === 'roles') {
                    loadServerRoles(serverId);
                } else if (tab.dataset.tab === 'emoji') {
                    loadServerEmoji(serverId);
                } else if (tab.dataset.tab === 'stickers') {
                    loadServerStickersForSettings(serverId);
                } else if (tab.dataset.tab === 'invites') {
                    loadServerInvites(serverId);
                } else if (tab.dataset.tab === 'webhooks') {
                    loadServerWebhooks(serverId);
                } else if (tab.dataset.tab === 'bots') {
                    loadServerBots(serverId);
                } else if (tab.dataset.tab === 'automod') {
                    loadServerAutomod(serverId);
                } else if (tab.dataset.tab === 'moderation') {
                    loadServerBans(serverId);
                } else if (tab.dataset.tab === 'audit-log') {
                    loadServerAuditLog(serverId);
                } else if (tab.dataset.tab === 'onboarding') {
                    loadOnboardingPresets(serverId);
                }
            });
        });
        
        modal.querySelector('#server-settings-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const serverId = modal.dataset.serverId;
            const name = document.getElementById('edit-server-name').value.trim();
            const description = document.getElementById('edit-server-description').value.trim();
            const verificationLevel = parseInt(document.getElementById('edit-server-verification').value);
            const defaultNotifications = parseInt(document.getElementById('edit-server-notifications').value);
            const maxReactions = parseInt(document.getElementById('edit-server-max-reactions').value) || 20;
            const error = document.getElementById('server-settings-error');
            
            if (!name) {
                error.textContent = 'Server name is required';
                return;
            }
            
            const result = await updateServer(serverId, { 
                name, 
                description: description || null,
                verification_level: verificationLevel,
                default_message_notifications: defaultNotifications,
                max_reactions_per_message: maxReactions
            });
            if (result) {
                showToast('Server settings saved', 'success');
            }
        });
        
        modal.querySelector('#create-role-btn').addEventListener('click', () => {
            openCreateRoleModal(modal.dataset.serverId);
        });
        
        modal.querySelector('#confirm-delete-server-btn').addEventListener('click', () => {
            deleteServer(modal.dataset.serverId);
            modal.classList.add('hidden');
        });
        
        // Server icon upload
        const iconInput = modal.querySelector('#server-icon-input');
        modal.querySelector('#change-server-icon-btn')?.addEventListener('click', () => iconInput?.click());
        iconInput?.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            
            if (file.size > 5 * 1024 * 1024) {
                showToast('Icon must be less than 5MB', 'error');
                return;
            }
            
            const serverId = modal.dataset.serverId;
            const result = await PlexiAPI.uploadServerIcon(serverId, file);
            if (result.error) {
                showToast('Failed to upload icon: ' + result.error.message, 'error');
            } else {
                showToast('Server icon updated!', 'success');
                const cacheBust = Date.now();
                // Update sidebar icon
                const sidebarItem = document.querySelector(`.server-item[data-server-id="${escapeCssSelector(serverId)}"]`);
                if (sidebarItem) {
                    loadServerIconByServerId(sidebarItem, serverId, cacheBust);
                }
                // Update preview in modal
                const preview = document.getElementById('server-icon-preview');
                if (preview) {
                    loadServerIconByServerId(preview, serverId, cacheBust);
                }
                // Update global state after a short delay to ensure DB sync
                setTimeout(() => loadServers(), 500);
            }
            iconInput.value = '';
        });
        
        // Channel settings save button
        modal.querySelector('#save-channel-settings-btn')?.addEventListener('click', async () => {
            const serverId = modal.dataset.serverId;
            const defaultChannelId = document.getElementById('default-channel-select')?.value || null;
            
            const result = await updateServer(serverId, { 
                default_channel_id: defaultChannelId ? String(defaultChannelId) : null
            });
            if (result) {
                showToast('Channel settings saved', 'success');
            }
        });
        
        // Emoji upload button
        const emojiInput = modal.querySelector('#emoji-upload-input');
        modal.querySelector('#upload-emoji-btn')?.addEventListener('click', () => emojiInput?.click());
        emojiInput?.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            if (!files.length) return;
            
            const serverId = modal.dataset.serverId;
            for (const file of files) {
                if (file.size > 256 * 1024) {
                    showToast(`${file.name} is too large (max 256KB)`, 'error');
                    continue;
                }
                
                // Get emoji name from filename (without extension)
                const name = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 32);
                
                const result = await PlexiAPI.createEmoji(serverId, name, file);
                if (result.error) {
                    showToast(`Failed to upload ${file.name}: ${result.error.message}`, 'error');
                } else {
                    showToast(`Emoji :${name}: uploaded!`, 'success');
                }
            }
            emojiInput.value = '';
            loadServerEmoji(serverId);
        });

        // Sticker upload button
        const stickerInput = modal.querySelector('#sticker-upload-input');
        modal.querySelector('#upload-sticker-btn')?.addEventListener('click', () => stickerInput?.click());
        stickerInput?.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            if (!files.length) return;
            
            const serverId = modal.dataset.serverId;
            for (const file of files) {
                if (file.size > 512 * 1024) {
                    showToast(`${file.name} is too large (max 512KB)`, 'error');
                    continue;
                }
                
                // Get sticker name from filename (without extension)
                const name = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 30);
                
                const result = await PlexiAPI.createSticker(serverId, name, file);
                if (result.error) {
                    showToast(`Failed to upload ${file.name}: ${result.error.message}`, 'error');
                } else {
                    showToast(`Sticker ${name} uploaded!`, 'success');
                }
            }
            stickerInput.value = '';
            loadServerStickersForSettings(serverId);
        });

        modal.querySelector('#create-webhook-btn')?.addEventListener('click', async () => {
            const serverId = modal.dataset.serverId;
            await createServerWebhook(serverId);
        });

        modal.querySelector('#send-webhook-test-btn')?.addEventListener('click', async () => {
            await sendWebhookTestMessage();
        });
    }
    
    // Populate form with current values
    modal.dataset.serverId = server.id;
    document.getElementById('edit-server-name').value = server.name;
    document.getElementById('edit-server-description').value = server.description || '';
    document.getElementById('edit-server-verification').value = server.verification_level || 0;
    document.getElementById('edit-server-notifications').value = server.default_message_notifications || 0;
    document.getElementById('server-settings-error').textContent = '';
    
    // Hide tabs based on permissions
    const serverId = server.id;
    const isOwner = String(server.owner_id) === String(AppState.currentUser?.id);
    
    const tabs = {
        'overview': isOwner || hasPermission(serverId, 'server.manage'),
        'channels': isOwner || hasPermission(serverId, 'channels.manage'),
        'roles': isOwner || hasPermission(serverId, 'roles.manage'),
        'emoji': isOwner || hasPermission(serverId, 'emojis.manage') || hasPermission(serverId, 'server.manage'),
        'stickers': isOwner || hasPermission(serverId, 'emojis.manage') || hasPermission(serverId, 'server.manage'),
        'invites': isOwner || hasPermission(serverId, 'invites.manage'),
        'webhooks': isOwner || hasPermission(serverId, 'webhooks.manage') || hasPermission(serverId, 'server.manage'),
        'automod': isOwner || hasPermission(serverId, 'server.automod') || hasPermission(serverId, 'server.manage'),
        'moderation': isOwner || hasPermission(serverId, 'members.kick') || hasPermission(serverId, 'members.ban'),
        'audit-log': isOwner || hasPermission(serverId, 'server.view_audit_log'),
        'onboarding': isOwner || hasPermission(serverId, 'server.manage') || hasPermission(serverId, 'onboarding.manage'),
        'delete': isOwner
    };
    
    modal.querySelectorAll('.settings-tab').forEach(tab => {
        const type = tab.dataset.tab;
        if (tabs[type] === false) {
            tab.classList.add('hidden');
        } else {
            tab.classList.remove('hidden');
        }
    });
    
    // Load current icon preview
    const preview = document.getElementById('server-icon-preview');
    if (preview) {
        preview.textContent = '';
        preview.style.backgroundImage = 'none';
        if (server.icon_url) {
            loadServerIconByServerId(preview, server.id);
        } else {
            preview.textContent = server.name.charAt(0).toUpperCase();
        }
    }
    
    // Reset to overview tab
    modal.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
    modal.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
    modal.querySelector('[data-tab="overview"]').classList.add('active');
    document.getElementById('panel-overview').classList.add('active');
    
    // AutoMod event handlers
    modal.querySelector('#create-automod-rule-btn')?.addEventListener('click', () => {
        resetAutomodEditor();
        document.getElementById('automod-editor-section').classList.remove('hidden');
        document.getElementById('automod-editor-section').scrollIntoView({ behavior: 'smooth' });
    });

    modal.querySelector('#automod-rule-type')?.addEventListener('change', (e) => {
        updateAutomodConfigVisibility(e.target.value);
    });

    modal.querySelector('#cancel-automod-rule-btn')?.addEventListener('click', () => {
        resetAutomodEditor();
    });

    modal.querySelector('#save-automod-rule-btn')?.addEventListener('click', () => {
        saveAutomodRule(modal.dataset.serverId);
    });

    modal.querySelector('#automod-action-timeout-check')?.addEventListener('change', (e) => {
        document.getElementById('automod-timeout-config')?.classList.toggle('hidden', !e.target.checked);
    });

    modal.querySelector('#open-regex-builder-btn')?.addEventListener('click', () => {
        openRegexBuilder();
    });

    modal.classList.remove('hidden');
}

// ==================== Role Management ====================

async function loadServerRoles(serverId) {
    const rolesList = document.getElementById('roles-list');
    if (!rolesList) return;

    showElementLoading(rolesList, 'Loading roles...');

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

        const roleColor = typeof role.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(role.color)
            ? role.color
            : '';
        const defaultBadge = role.is_default ? '<span class="badge">Default</span>' : '';
        const permCount = Object.values(role.permissions || {}).filter(Boolean).length;
        const permLabel = `${permCount} permission${permCount === 1 ? '' : 's'}`;
        const tags = [
            role.hoist ? '<span class="tag">Hoist</span>' : '',
            role.mentionable ? '<span class="tag">Mentionable</span>' : ''
        ].filter(Boolean).join('');
        
        item.innerHTML = `
            <div class="role-main">
                <div class="role-color"></div>
                <div class="role-info">
                    <div class="role-title">
                        <span class="role-name">${escapeHtml(role.name)}</span>
                        ${defaultBadge}
                        ${tags}
                    </div>
                    <div class="role-meta">${permLabel}</div>
                </div>
            </div>
            <div class="role-actions">
                <button class="icon-btn edit-role-btn" title="Edit">
                    <i class="ph ph-pencil-simple"></i>
                </button>
                ${!role.is_default ? `
                <button class="icon-btn delete-role-btn" title="Delete">
                    <i class="ph ph-trash"></i>
                </button>
                ` : ''}
            </div>
        `;

        if (roleColor) {
            const colorEl = item.querySelector('.role-color');
            if (colorEl) {
                colorEl.style.backgroundColor = roleColor;
            }
        }
        
        item.querySelector('.edit-role-btn')?.addEventListener('click', () => openEditRoleModal(serverId, role));
        item.querySelector('.delete-role-btn')?.addEventListener('click', () => deleteRole(serverId, role.id, role.name));
        
        rolesList.appendChild(item);
    });
}

const AVAILABLE_PERMISSIONS = {
    'administrator': 'Administrator (Full Access)',
    'server.manage': 'Manage Server',
    'server.view_audit_log': 'View Audit Log',
    'server.automod': 'Manage AutoMod',
    'channels.view': 'View Channels',
    'channels.manage': 'Manage Channels',
    'roles.manage': 'Manage Roles',
    'members.kick': 'Kick Members',
    'members.ban': 'Ban Members',
    'messages.read': 'Read Messages',
    'members.manage_roles': 'Manage Member Roles',
    'members.manage_nicknames': 'Manage Nicknames',
    'invites.create': 'Create Invites',
    'invites.manage': 'Manage Invites',
    'messages.send': 'Send Messages',
    'messages.attach_files': 'Attach Files',
    'messages.embed_links': 'Embed Links',
    'messages.manage': 'Manage Messages',
    'messages.mention_everyone': 'Mention Everyone',
    'messages.add_reactions': 'Add Reactions',
    'messages.use_external_emojis': 'Use External Emojis',
    'messages.bypass_slowmode': 'Bypass Slowmode',
    'voice.connect': 'Connect to Voice',
    'voice.speak': 'Speak in Voice',
    'voice.mute_members': 'Mute Members',
    'voice.deafen_members': 'Deafen Members',
    'voice.move_members': 'Move Members',
    'events.view': 'View Events',
    'events.manage': 'Manage Events',
    'emojis.manage': 'Manage Emojis',
    'templates.manage': 'Manage Templates',
    'onboarding.manage': 'Manage Onboarding'
};

function openCreateRoleModal(serverId) {
    let modal = document.getElementById('role-modal');
    if (!modal) {
        modal = createRoleModal();
    }
    
    modal.dataset.serverId = serverId;
    modal.dataset.roleId = '';
    modal.querySelector('.modal-header h2').textContent = 'Create Role';
    
    // Reset form
    const nameInput = document.getElementById('role-name');
    const nameHint = document.getElementById('role-name-hint');
    nameInput.value = 'New Role';
    nameInput.disabled = false;
    if (nameHint) nameHint.textContent = '';
    document.getElementById('role-color').value = '#99aab5';
    document.getElementById('role-hoist').checked = false;
    document.getElementById('role-mentionable').checked = false;
    const permFilter = document.getElementById('role-perm-filter');
    if (permFilter) permFilter.value = '';
    modal.querySelectorAll('.perm-item').forEach(item => item.classList.remove('hidden'));
    
    // Clear permissions
    modal.querySelectorAll('.perm-checkbox').forEach(cb => cb.checked = false);
    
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
    const nameInput = document.getElementById('role-name');
    const nameHint = document.getElementById('role-name-hint');
    nameInput.value = role.name;
    nameInput.disabled = !!role.is_default;
    if (nameHint) {
        nameHint.textContent = role.is_default ? 'Default role name cannot be changed' : '';
    }
    document.getElementById('role-color').value = role.color || '#99aab5';
    document.getElementById('role-hoist').checked = role.hoist || false;
    document.getElementById('role-mentionable').checked = role.mentionable || false;
    const permFilter = document.getElementById('role-perm-filter');
    if (permFilter) permFilter.value = '';
    modal.querySelectorAll('.perm-item').forEach(item => item.classList.remove('hidden'));
    
    // Populate permissions
    const perms = role.permissions || {};
    modal.querySelectorAll('.perm-checkbox').forEach(cb => {
        cb.checked = !!perms[cb.dataset.perm];
    });
    
    document.getElementById('role-error').textContent = '';
    modal.classList.remove('hidden');
}

function createRoleModal() {
    const modal = document.createElement('div');
    modal.id = 'role-modal';
    modal.className = 'modal hidden';
    
    let permsHtml = '';
    for (const [key, label] of Object.entries(AVAILABLE_PERMISSIONS)) {
        permsHtml += `
            <div class="perm-item" data-label="${label.toLowerCase()}" data-perm="${key}">
                <label class="checkbox-label">
                    <input type="checkbox" class="perm-checkbox" data-perm="${key}">
                    <span>${label}</span>
                </label>
            </div>
        `;
    }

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
                    <div class="input-hint" id="role-name-hint"></div>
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
                
                <div class="permissions-section">
                    <h3>Permissions</h3>
                    <div class="permissions-toolbar">
                        <input type="text" id="role-perm-filter" placeholder="Filter permissions">
                        <div class="perm-actions">
                            <button type="button" class="btn btn-secondary btn-small" id="role-perm-select-all">Select all</button>
                            <button type="button" class="btn btn-secondary btn-small" id="role-perm-clear">Clear</button>
                        </div>
                    </div>
                    <div class="permissions-list">
                        ${permsHtml}
                    </div>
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
        
        const perms = {};
        modal.querySelectorAll('.perm-checkbox').forEach(cb => {
            if (cb.checked) perms[cb.dataset.perm] = true;
        });

        const data = {
            name: document.getElementById('role-name').value.trim(),
            color: document.getElementById('role-color').value,
            hoist: document.getElementById('role-hoist').checked,
            mentionable: document.getElementById('role-mentionable').checked,
            permissions: perms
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

    const permFilter = modal.querySelector('#role-perm-filter');
    if (permFilter) {
        permFilter.addEventListener('input', () => {
            const term = permFilter.value.trim().toLowerCase();
            modal.querySelectorAll('.perm-item').forEach(item => {
                const label = item.dataset.label || '';
                const permKey = item.dataset.perm || '';
                const match = !term || label.includes(term) || permKey.includes(term);
                item.classList.toggle('hidden', !match);
            });
        });
    }

    const selectAllBtn = modal.querySelector('#role-perm-select-all');
    if (selectAllBtn) {
        selectAllBtn.addEventListener('click', () => {
            modal.querySelectorAll('.perm-checkbox').forEach(cb => cb.checked = true);
        });
    }

    const clearBtn = modal.querySelector('#role-perm-clear');
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            modal.querySelectorAll('.perm-checkbox').forEach(cb => cb.checked = false);
        });
    }
    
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
    const serverId = String(data.id || data.server_id);
    if (!AppState.servers.find(s => String(s.id) === serverId)) {
        // Ensure data object has id field if it came as server_id
        if (!data.id && data.server_id) data.id = data.server_id;
        AppState.servers.push(data);
        renderServerList();
    }
}

function handleServerUpdate(data) {
    const serverId = String(data.id || data.server_id);
    const index = AppState.servers.findIndex(s => String(s.id) === serverId);
    if (index !== -1) {
        AppState.servers[index] = { ...AppState.servers[index], ...data };
        renderServerList();
        
        if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
            AppState.currentServer = AppState.servers[index];
            const headerTitle = document.getElementById('channel-header')?.querySelector('h2');
            if (headerTitle) headerTitle.textContent = data.name || AppState.currentServer.name;
        }
    }
}

function handleServerDelete(data) {
    const serverId = String(data.id || data.server_id);
    AppState.servers = AppState.servers.filter(s => String(s.id) !== serverId);
    renderServerList();
    
    if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
        AppState.currentServer = null;
        AppState.currentChannel = null;
        selectServer('home');
    }
}

// ==================== Server Settings Helpers ====================

async function loadChannelSettings(serverId) {
    const defaultSelect = document.getElementById('default-channel-select');
    const systemSelect = document.getElementById('system-channel-select');
    if (!defaultSelect || !systemSelect) return;
    
    // Get channels for this server
    const channels = AppState.channels[serverId] || [];
    const textChannels = channels.filter(c => c.channel_type === 'text');
    
    // Get current server settings
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    
    // Populate default channel select
    defaultSelect.innerHTML = '<option value="">Select a channel...</option>' + 
        textChannels.map(c => `<option value="${c.id}" ${String(c.id) === String(server?.default_channel_id) ? 'selected' : ''}>#${escapeHtml(c.name)}</option>`).join('');
    
    // Populate system channel select
    systemSelect.innerHTML = '<option value="">None (disabled)</option>' + 
        textChannels.map(c => `<option value="${c.id}" ${String(c.id) === String(server?.system_channel_id) ? 'selected' : ''}>#${escapeHtml(c.name)}</option>`).join('');
}

async function loadServerEmoji(serverId) {
    const list = document.getElementById('server-emoji-list');
    const limitHint = document.getElementById('emoji-limit-hint');
    if (!list) return;

    showElementLoading(list, 'Loading emoji...');

    const result = await PlexiAPI.getServerEmojis(serverId);
    if (result.error) {
        list.innerHTML = '<div class="error">Failed to load emoji</div>';
        return;
    }

    const emoji = Array.isArray(result) ? result : [];

    // Update limit hint
    if (limitHint) {
        limitHint.textContent = `${emoji.length} / 50 slots used`;
    }

    if (emoji.length === 0) {
        list.innerHTML = '<div class="empty">No custom emoji yet. Upload some!</div>';
        return;
    }
    
    list.innerHTML = emoji.map(e => `
        <div class="emoji-item" data-emoji-id="${escapeAttribute(e.id)}">
            <img src="${sanitizeUrl(getAuthenticatedMediaUrl(e.url))}" alt=":${escapeAttribute(e.name)}:" class="emoji-preview" loading="lazy">
            <div class="emoji-info">
                <span class="emoji-name">:${escapeHtml(e.name)}:</span>
                <span class="emoji-uploader">by ${escapeHtml(e.uploader_username || 'Unknown')}</span>
            </div>
            <div class="emoji-actions">
                <button class="icon-btn copy-emoji-btn" title="Copy emoji code" data-code=":${escapeAttribute(e.name)}:">
                    <i class="ph ph-copy-simple"></i>
                </button>
                <button class="icon-btn delete-emoji-btn" title="Delete emoji" data-emoji-id="${escapeAttribute(e.id)}" data-emoji-name="${escapeAttribute(e.name)}">
                    <i class="ph ph-trash"></i>
                </button>
            </div>
        </div>
    `).join('');
    
    // Add event listeners
    list.querySelectorAll('.copy-emoji-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            navigator.clipboard.writeText(btn.dataset.code);
            showToast('Emoji code copied!', 'success');
        });
    });
    
    list.querySelectorAll('.delete-emoji-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const emojiId = btn.dataset.emojiId;
            const emojiName = btn.dataset.emojiName;
            if (!confirm(`Delete emoji :${emojiName}:?`)) return;
            
            const result = await PlexiAPI.deleteEmoji(serverId, emojiId);
            if (result.error) {
                showToast('Failed to delete emoji: ' + result.error.message, 'error');
            } else {
                showToast('Emoji deleted', 'success');
                loadServerEmoji(serverId);
            }
        });
    });
}

async function loadServerInvites(serverId) {
    const list = document.getElementById('server-invites-list');
    if (!list) return;

    showElementLoading(list, 'Loading invites...');

    const result = await PlexiAPI.getServerInvites(serverId);
    if (result.error) {
        list.innerHTML = '<div class="error">Failed to load invites</div>';
        return;
    }

    const invites = Array.isArray(result) ? result : [];

    if (invites.length === 0) {
        list.innerHTML = '<div class="empty-state">No active invites</div>';
        return;
    }
    
    list.innerHTML = invites.map(invite => `
        <div class="invite-item" data-code="${escapeAttribute(encodeURIComponent(invite.code))}">
            <div class="invite-info">
                <span class="invite-code">${escapeHtml(invite.code)}</span>
                <span class="invite-uses">${invite.uses || 0}${invite.max_uses ? '/' + invite.max_uses : ''} uses</span>
                <span class="invite-creator">by ${escapeHtml(invite.inviter?.username || 'Unknown')}</span>
            </div>
            <button class="btn btn-small btn-danger delete-invite-btn" title="Delete this invite">Delete</button>
        </div>
    `).join('');
    
    list.querySelectorAll('.delete-invite-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const inviteItem = btn.closest('.invite-item');
            const code = decodeURIComponent(inviteItem.dataset.code || '');
            
            // Disable button and show loading state
            btn.disabled = true;
            btn.dataset.originalText = 'Delete';
            btn.innerHTML = renderSpinner('xs') + ' Deleting...';
            
            const result = await PlexiAPI.deleteInvite(code);
            if (result.error) {
                showToast('Failed to delete invite', 'error');
                btn.disabled = false;
                btn.textContent = 'Delete';
            } else {
                showToast('Invite deleted', 'success');
                // Remove the item from DOM immediately
                inviteItem.remove();
                // Check if list is now empty
                if (list.querySelectorAll('.invite-item').length === 0) {
                    list.innerHTML = '<div class="empty-state">No active invites</div>';
                }
            }
        });
    });
}

async function loadServerWebhooks(serverId) {
    const list = document.getElementById('server-webhooks-list');
    const channelSelect = document.getElementById('webhook-channel-select');
    if (!list || !channelSelect) return;

    showElementLoading(list, 'Loading webhooks...');

    const channels = AppState.channels?.[serverId] || [];
    const textChannels = channels.filter(ch => (ch.channel_type || '').toLowerCase() === 'text');
    channelSelect.innerHTML = '<option value="">Select a channel...</option>' +
        textChannels.map(ch => `<option value="${String(ch.id)}">${escapeHtml(ch.name || 'unnamed')}</option>`).join('');

    const result = await PlexiAPI.getServerWebhooks(serverId);
    if (result.error) {
        list.innerHTML = '<div class="error">Failed to load webhooks</div>';
        return;
    }

    renderServerWebhooksList(serverId, Array.isArray(result) ? result : []);
}

function openWebhookSecretModal(webhookUrl) {
    if (!webhookUrl) return;

    let modal = document.getElementById('webhook-secret-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'webhook-secret-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Webhook Secret</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="modal-body">
                    <p class="settings-hint">Store this securely. You may not be able to retrieve it again without regenerating.</p>
                    <div class="form-group">
                        <label for="webhook-secret-url">Webhook URL</label>
                        <input id="webhook-secret-url" class="form-input" type="text" readonly>
                    </div>
                    <div class="form-group">
                        <label for="webhook-secret-token">Webhook Secret Token</label>
                        <input id="webhook-secret-token" class="form-input" type="text" readonly>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" id="copy-webhook-token-btn">Copy Token</button>
                    <button class="btn btn-secondary" id="copy-webhook-url-btn">Copy URL</button>
                    <button class="btn btn-primary" data-close>Done</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('.modal-overlay')?.addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.classList.add('hidden'));
        });

        modal.querySelector('#copy-webhook-token-btn')?.addEventListener('click', async () => {
            const tokenInput = document.getElementById('webhook-secret-token');
            if (!tokenInput?.value) return;
            try {
                await navigator.clipboard.writeText(tokenInput.value);
                showToast('Webhook token copied', 'success');
                         } catch {
                showToast('Failed to copy webhook token', 'error');
            }
        });

        modal.querySelector('#copy-webhook-url-btn')?.addEventListener('click', async () => {
            const urlInput = document.getElementById('webhook-secret-url');
            if (!urlInput?.value) return;
            try {
                await navigator.clipboard.writeText(urlInput.value);
                showToast('Webhook URL copied', 'success');
            } catch {
                showToast('Failed to copy webhook URL', 'error');
            }
        });
    }

    const urlInput = modal.querySelector('#webhook-secret-url');
    const tokenInput = modal.querySelector('#webhook-secret-token');
    if (urlInput) urlInput.value = webhookUrl;
    if (tokenInput) tokenInput.value = webhookUrl.split('/').pop() || '';

    modal.classList.remove('hidden');
}

function renderServerWebhooksList(serverId, webhooks) {
    const list = document.getElementById('server-webhooks-list');
    if (!list) return;

    if (!webhooks.length) {
        list.innerHTML = '<div class="empty-state">No webhooks configured for this server.</div>';
        return;
    }

    list.innerHTML = webhooks.map(w => {
        const channel = (AppState.channels?.[serverId] || []).find(ch => String(ch.id) === String(w.channel_id));
        const avatarUrl = w.avatar_url ? getAuthenticatedMediaUrl(w.avatar_url) : '';
        const avatarHtml = avatarUrl 
            ? `<img src="${sanitizeUrl(avatarUrl)}" alt="" class="webhook-item-avatar">`
            : `<div class="webhook-item-avatar-fallback"><i class="ph ph-user"></i></div>`;
            
        return `
            <div class="webhook-item" data-webhook-id="${escapeAttribute(String(w.id))}">
                ${avatarHtml}
                <div class="webhook-item-main">
                    <div class="webhook-item-name">${escapeHtml(w.name || 'Webhook')}</div>
                    <div class="webhook-item-meta">
                        <span>ID: ${escapeHtml(String(w.id))}</span>
                        <span>Channel: #${escapeHtml(channel?.name || String(w.channel_id))}</span>
                    </div>
                </div>
                <div class="webhook-item-actions">
                    <button class="btn btn-secondary btn-small webhook-copy-url-btn">Copy URL</button>
                    <button class="btn btn-secondary btn-small webhook-regenerate-btn">Regenerate Token</button>
                    <button class="btn btn-secondary btn-small webhook-edit-btn">Edit</button>
                    <button class="btn btn-danger btn-small webhook-delete-btn">Delete</button>
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.webhook-copy-url-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const webhookId = e.target.closest('.webhook-item')?.dataset.webhookId;
            if (!webhookId) return;
            const webhookUrl = webhookSecretCache.get(String(webhookId));
            if (!webhookUrl) {
                showToast('No cached token for this webhook. Regenerate token first.', 'error');
                return;
            }
            try {
                await navigator.clipboard.writeText(webhookUrl);
                showToast('Webhook URL copied', 'success');
            } catch {
                showToast('Failed to copy webhook URL', 'error');
            }
        });
    });

    list.querySelectorAll('.webhook-regenerate-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const webhookId = e.target.closest('.webhook-item')?.dataset.webhookId;
            if (!webhookId) return;
            if (!confirm('Regenerate token? Existing integrations will stop working until updated.')) return;

            const result = await PlexiAPI.regenerateWebhookToken(webhookId);
            if (result?.error) {
                showToast('Failed to regenerate webhook token: ' + result.error.message, 'error');
                return;
            }

            const urlText = result?.url || '';
            if (urlText) {
                webhookSecretCache.set(String(webhookId), urlText);
            }
            if (urlText) {
                openWebhookSecretModal(urlText);
                showToast('Token regenerated', 'success');
            } else {
                showToast('Token regenerated', 'success');
            }
        });
    });

    list.querySelectorAll('.webhook-edit-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const webhookId = e.target.closest('.webhook-item')?.dataset.webhookId;
            if (!webhookId) return;

            const currentName = e.target.closest('.webhook-item')?.querySelector('.webhook-item-name')?.textContent || '';
            const newName = prompt('Webhook name', currentName);
            if (newName === null) return;

            const newAvatar = prompt('Webhook avatar URL (leave blank to clear)', '');
            if (newAvatar === null) return;

            const payload = { name: newName.trim() };
            payload.avatar_url = newAvatar.trim();

            const result = await PlexiAPI.updateWebhook(webhookId, payload);
            if (result?.error) {
                showToast('Failed to update webhook: ' + result.error.message, 'error');
                return;
            }

            showToast('Webhook updated', 'success');
            loadServerWebhooks(serverId);
        });
    });

    list.querySelectorAll('.webhook-delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const webhookId = e.target.closest('.webhook-item')?.dataset.webhookId;
            if (!webhookId) return;
            if (!confirm('Delete this webhook?')) return;

            const result = await PlexiAPI.deleteWebhook(webhookId);
            if (result?.error) {
                showToast('Failed to delete webhook: ' + result.error.message, 'error');
                return;
            }
            showToast('Webhook deleted', 'success');
            loadServerWebhooks(serverId);
        });
    });
}

async function createServerWebhook(serverId) {
    const channelSelect = document.getElementById('webhook-channel-select');
    const nameInput = document.getElementById('webhook-name-input');
    const avatarInput = document.getElementById('webhook-avatar-input');
    const resultEl = document.getElementById('webhook-create-result');

    if (!channelSelect || !nameInput || !avatarInput || !resultEl) return;

    const channelId = (channelSelect.value || '').trim();
    const name = (nameInput.value || '').trim();
    const avatarUrl = (avatarInput.value || '').trim();

    if (!channelId) {
        showToast('Select a channel for the webhook', 'error');
        return;
    }
    if (!name) {
        showToast('Webhook name is required', 'error');
        return;
    }

    const result = await PlexiAPI.createWebhook(channelId, name, avatarUrl || null);
    if (result?.error) {
        resultEl.textContent = '';
        showToast('Failed to create webhook: ' + result.error.message, 'error');
        return;
    }

    const urlText = result?.url || '';
    if (urlText && result?.id) {
        webhookSecretCache.set(String(result.id), urlText);
    }
    if (urlText) {
        resultEl.textContent = 'Webhook created. Secret shown below.';
        openWebhookSecretModal(urlText);
    } else {
        resultEl.textContent = 'Webhook created.';
    }

    nameInput.value = '';
    avatarInput.value = '';
    showToast('Webhook created', 'success');
    await loadServerWebhooks(serverId);
}

async function sendWebhookTestMessage() {
    const idInput = document.getElementById('webhook-test-id');
    const tokenInput = document.getElementById('webhook-test-token');
    const contentInput = document.getElementById('webhook-test-content');
    if (!idInput || !tokenInput || !contentInput) return;

    const webhookId = (idInput.value || '').trim();
    const token = (tokenInput.value || '').trim();
    const content = (contentInput.value || '').trim();

    if (!webhookId || !token) {
        showToast('Webhook ID and token are required', 'error');
        return;
    }

    const result = await PlexiAPI.executeWebhook(webhookId, token, content || 'Webhook test message', { wait: false });
    if (result?.error) {
        showToast('Webhook test failed: ' + result.error.message, 'error');
        return;
    }
    showToast('Webhook test message sent', 'success');
}

async function loadServerBans(serverId) {
    const list = document.getElementById('bans-list');
    if (!list) return;

    showElementLoading(list, 'Loading bans...');

    const result = await PlexiAPI.getBans(serverId);
    if (result.error) {
        list.innerHTML = '<div class="error">Failed to load bans</div>';
        return;
    }

    const bans = Array.isArray(result) ? result : [];

    if (bans.length === 0) {
        list.innerHTML = '<div class="empty-state">No banned users</div>';
        return;
    }
    
    list.innerHTML = bans.map(ban => `
        <div class="ban-item" data-user-id="${ban.user_id}">
            <div class="ban-info">
                <span class="ban-username">${escapeHtml(ban.user?.username || 'Unknown User')}</span>
                <span class="ban-reason">${ban.reason ? escapeHtml(ban.reason) : 'No reason provided'}</span>
            </div>
            <button class="btn btn-small btn-secondary unban-btn" title="Unban this user">Unban</button>
        </div>
    `).join('');
    
    list.querySelectorAll('.unban-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const userId = btn.closest('.ban-item').dataset.userId;
            const result = await PlexiAPI.unbanMember(serverId, userId);
            if (result.error) {
                showToast('Failed to unban user', 'error');
            } else {
                showToast('User unbanned', 'success');
                loadServerBans(serverId);
            }
        });
    });
}

async function loadServerAuditLog(serverId) {
    const list = document.getElementById('audit-log-list');
    if (!list) return;

    showElementLoading(list, 'Loading audit log...');

    const result = await PlexiAPI.getAuditLog(serverId, 50);
    if (result.error) {
        list.innerHTML = '<div class="error">Failed to load audit log</div>';
        return;
    }

    const entries = Array.isArray(result) ? result : (result.entries || []);

    if (entries.length === 0) {
        list.innerHTML = '<div class="empty-state">No audit log entries</div>';
        return;
    }
    
    list.innerHTML = entries.map(entry => `
        <div class="audit-entry">
            <div class="audit-info">
                <span class="audit-user">${escapeHtml(entry.user?.username || 'Unknown')}</span>
                <span class="audit-action">${formatAuditAction(entry.action)}</span>
                <span class="audit-target">${escapeHtml(entry.target_name || '')}</span>
            </div>
            <span class="audit-time">${formatTimestamp(entry.created_at)}</span>
        </div>
    `).join('');
}


async function loadOnboardingPresets(serverId) {
    const container = document.getElementById('onboarding-presets-container');
    if (!container) return;

    const presets = [
        { id: 'community', name: 'Community', icon: '<i class="ph ph-users"></i>', desc: 'Welcome channel, rules, roles setup for new members' },
        { id: 'gaming', name: 'Gaming', icon: '<i class="ph ph-game-controller"></i>', desc: 'Game roles, LFG channel, voice channels setup' },
        { id: 'education', name: 'Education', icon: '<i class="ph ph-book-open"></i>', desc: 'Course channels, study groups, resources' },
        { id: 'business', name: 'Business', icon: '<i class="ph ph-briefcase"></i>', desc: 'Announcements, departments, project channels' },
        { id: 'open_source', name: 'Open Source', icon: '<i class="ph ph-code"></i>', desc: 'Contributing guide, issues channel, dev roles' },
    ];

    container.innerHTML = presets.map(p => `
        <div class="feature-preset-card" data-preset="${p.id}">
            <div class="feature-preset-icon">${p.icon}</div>
            <div class="feature-preset-info">
                <h4>${escapeHtml(p.name)}</h4>
                <p>${escapeHtml(p.desc)}</p>
            </div>
            <button class="btn btn-secondary btn-sm apply-preset-btn" data-preset-id="${p.id}">Apply</button>
        </div>
    `).join('');

    // Attach click handlers
    container.querySelectorAll('.apply-preset-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const presetId = btn.dataset.presetId;
            btn.disabled = true;
            btn.dataset.originalText = 'Apply';
            btn.innerHTML = renderSpinner('xs') + ' Applying...';
            try {
                const result = await PlexiAPI.applyOnboardingPreset(serverId, presetId);
                if (result.error) {
                    showToast('Failed to apply preset: ' + result.error.message, 'error');
                    btn.textContent = 'Apply';
                    btn.disabled = false;
                    return;
                }
                showToast(`${presets.find(p => p.id === presetId)?.name || 'Preset'} onboarding applied!`, 'success');
                btn.innerHTML = '<i class="ph ph-check"></i> Applied';
                btn.classList.remove('btn-secondary');
                btn.classList.add('btn-primary');
            } catch {
                showToast('Failed to apply preset', 'error');
                btn.textContent = 'Apply';
                btn.disabled = false;
            }
        });
    });
}

function formatAuditAction(action) {
    if (!action) return 'performed action';
    
    const actionKey = String(action).toUpperCase();
    const actions = {
        'CHANNEL_CREATE': 'created channel',
        'CHANNEL_UPDATE': 'updated channel',
        'CHANNEL_DELETE': 'deleted channel',
        'MEMBER_JOIN': 'joined server',
        'MEMBER_LEAVE': 'left server',
        'MEMBER_KICK': 'kicked member',
        'MEMBER_BAN': 'banned member',
        'MEMBER_UNBAN': 'unbanned member',
        'ROLE_CREATE': 'created role',
        'ROLE_UPDATE': 'updated role',
        'ROLE_DELETE': 'deleted role',
        'INVITE_CREATE': 'created invite',
        'INVITE_DELETE': 'deleted invite',
        'SERVER_CREATE': 'created server',
        'SERVER_UPDATE': 'updated server',
        'SERVER_DELETE': 'deleted server',
        'OVERRIDE_CREATE': 'created permission override',
        'OVERRIDE_UPDATE': 'updated permission override',
        'OVERRIDE_DELETE': 'deleted permission override'
    };
    return actions[actionKey] || action.toLowerCase().replace(/_/g, ' ');
}

/**
 * Mark a server as having unread activity
 * @param {string} serverId - Server ID
 * @param {boolean} hasActivity - Whether there is activity
 */
function markServerActivity(serverId, hasActivity) {
    if (!serverId) return;
    
    const id = String(serverId);
    if (hasActivity) {
        serverActivity.set(id, true);
    } else {
        serverActivity.delete(id);
    }
    
    const item = document.querySelector(`.server-item[data-server-id="${escapeCssSelector(id)}"]`);
    if (item) {
        if (hasActivity && !item.classList.contains('active')) {
            item.classList.add('has-activity');
            if (!item.querySelector('.activity-dot')) {
                const dot = document.createElement('div');
                dot.className = 'activity-dot';
                item.appendChild(dot);
            }
        } else {
            item.classList.remove('has-activity');
            item.querySelector('.activity-dot')?.remove();
        }
    }
}

// ==================== Unread Counts ====================

async function refreshUnreadCounts() {
    const result = await PlexiAPI.getAllUnreadCounts();
    if (!result.error && result.unread_counts) {
        AppState.unreadCounts = result.unread_counts;
        updateUnreadUI();
        // Also fetch last read positions for channels with unread
        const channelIds = Object.keys(result.unread_counts).filter(k => result.unread_counts[k] > 0).slice(0, 20);
        const results = await Promise.allSettled(channelIds.map(cid => PlexiAPI.getLastRead(cid)));
        results.forEach((res, i) => {
            if (res.status === 'fulfilled' && res.value && !res.value.error) {
                const cid = channelIds[i];
                AppState.lastRead[cid] = { messageId: res.value.last_read_message_id, timestamp: res.value.last_read_at };
            }
        });
    }
}

function updateUnreadUI() {
    // 1. Update channel items in current sidebar
    Object.entries(AppState.unreadCounts).forEach(([channelId, count]) => {
        const item = document.querySelector(`.channel-item[data-channel-id="${escapeCssSelector(channelId)}"]`);
        if (item) {
            let badge = item.querySelector('.unread-count-badge');
            if (count > 0) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'unread-count-badge';
                    item.appendChild(badge);
                }
                badge.textContent = count > 99 ? '99+' : count;
            } else if (badge) {
                badge.remove();
            }
        }
    });

    // 2. Update server icons based on their channels' unread counts
    const serverUnreads = {};
    const dmUnreads = [];

    // Pre-calculate channel -> server map to avoid O(N^2) nested scan
    const channelToServer = {};
    for (const [sid, channels] of Object.entries(AppState.channels)) {
        if (Array.isArray(channels)) {
            for (const c of channels) {
                channelToServer[String(c.id)] = sid;
            }
        }
    }

    Object.entries(AppState.unreadCounts).forEach(([channelId, count]) => {
        if (count <= 0) return;

        const serverId = channelToServer[String(channelId)];
        if (serverId) {
            serverUnreads[serverId] = (serverUnreads[serverId] || 0) + count;
        } else {
            // If not in our known server channels map, assume it's a DM or unloaded channel
            // For now, we count it as DM if we can't map it to a server
            dmUnreads.push(count);
        }
    });

    // Mark servers with activity
    AppState.servers.forEach(server => {
        const sid = String(server.id);
        const hasUnread = (serverUnreads[sid] || 0) > 0;
        markServerActivity(sid, hasUnread);
    });

    // Mark Home icon if there are unread DMs
    const hasDmUnread = dmUnreads.length > 0;
    const homeItem = document.querySelector('.server-item.home');
    if (homeItem) {
        if (hasDmUnread && !homeItem.classList.contains('active')) {
            homeItem.classList.add('has-activity');
            if (!homeItem.querySelector('.activity-dot')) {
                const dot = document.createElement('div');
                dot.className = 'activity-dot';
                homeItem.appendChild(dot);
            }
        } else {
            homeItem.classList.remove('has-activity');
            homeItem.querySelector('.activity-dot')?.remove();
        }
    }

    // 3. Update global unread indicator (tab title)
    updateTotalUnreadBadge();
}

function updateTotalUnreadBadge() {
    const channelTotal = Object.values(AppState.unreadCounts).reduce((acc, count) => acc + count, 0);
    const notifTotal = (typeof NotificationManager !== 'undefined') ? NotificationManager.unreadCount : 0;
    const total = channelTotal + notifTotal;
    if (total > 0) {
        document.title = `(${total}) Plexichat`;
    } else {
        document.title = 'Plexichat';
    }
}

// Server template definitions
const SERVER_TEMPLATES = {
    blank: { channels: [] },
    gaming: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'General chat' },
            { name: 'looking-for-group', channel_type: 'text', topic: 'Find teammates' },
            { name: 'clips', channel_type: 'text', topic: 'Share your best moments' },
            { name: 'voice-chat', channel_type: 'voice' },
            { name: 'game-night', channel_type: 'voice' }
        ]
    },
    study: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'General discussion' },
            { name: 'resources', channel_type: 'text', topic: 'Share study materials' },
            { name: 'questions', channel_type: 'text', topic: 'Ask for help' },
            { name: 'study-room', channel_type: 'voice' },
            { name: 'quiet-focus', channel_type: 'voice' }
        ]
    },
    team: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Important updates' },
            { name: 'general', channel_type: 'text', topic: 'Team chat' },
            { name: 'projects', channel_type: 'text', topic: 'Project discussions' },
            { name: 'random', channel_type: 'text', topic: 'Off-topic chat' },
            { name: 'meeting-room', channel_type: 'voice' },
            { name: 'standup', channel_type: 'voice' }
        ]
    },
    community: {
        channels: [
            { name: 'welcome', channel_type: 'text', topic: 'Say hello!' },
            { name: 'rules', channel_type: 'text', topic: 'Community guidelines' },
            { name: 'general', channel_type: 'text', topic: 'Main chat' },
            { name: 'introductions', channel_type: 'text', topic: 'Introduce yourself' },
            { name: 'off-topic', channel_type: 'text', topic: 'Random discussions' },
            { name: 'lounge', channel_type: 'voice' }
        ]
    },
    friends: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Hang out' },
            { name: 'memes', channel_type: 'text', topic: 'Share funny stuff' },
            { name: 'plans', channel_type: 'text', topic: 'Make plans' },
            { name: 'hangout', channel_type: 'voice' }
        ]
    },
    business: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Company-wide announcements' },
            { name: 'general', channel_type: 'text', topic: 'General team discussion' },
            { name: 'random', channel_type: 'text', topic: 'Off-topic and watercooler chat' },
            { name: 'team-huddle', channel_type: 'voice' }
        ]
    },
    engineering: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Engineering announcements' },
            { name: 'general', channel_type: 'text', topic: 'Engineering discussion' },
            { name: 'dev', channel_type: 'text', topic: 'Active development and PRs' },
            { name: 'incidents', channel_type: 'text', topic: 'Incident response and postmortems' },
            { name: 'releases', channel_type: 'text', topic: 'Release notes and rollouts' },
            { name: 'standup', channel_type: 'voice' }
        ]
    },
    product: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Product team hub' },
            { name: 'launch-plan', channel_type: 'text', topic: 'Go-to-market and launch checklist' },
            { name: 'milestones', channel_type: 'text', topic: 'Roadmap and milestone tracking' },
            { name: 'feedback', channel_type: 'text', topic: 'User and stakeholder feedback' },
            { name: 'bugs', channel_type: 'text', topic: 'Issue triage and reporting' },
            { name: 'sprint-room', channel_type: 'voice' }
        ]
    },
    sales: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Sales team hub' },
            { name: 'leads', channel_type: 'text', topic: 'New leads and pipeline' },
            { name: 'campaigns', channel_type: 'text', topic: 'Marketing campaign coordination' },
            { name: 'content', channel_type: 'text', topic: 'Content and asset collaboration' },
            { name: 'deals', channel_type: 'text', topic: 'Active deal discussion' },
            { name: 'sales-floor', channel_type: 'voice' }
        ]
    }
};

async function createServer(name, description, template) {
    const result = await PlexiAPI.createServer(name, description);
    if (result.error) {
        showToast('Failed to create server: ' + result.error.message, 'error');
        return null;
    }

    // Optimistically insert the new server so it appears in the rail
    // immediately, without waiting for the GET /servers cache to refresh.
    if (result && result.id) {
        const exists = (AppState.servers || []).some(s => String(s.id) === String(result.id));
        if (!exists) {
            AppState.servers = [...(AppState.servers || []), result];
            if (typeof renderServerList === 'function') await renderServerList();
        }
    }

    const templateDef = SERVER_TEMPLATES[template || 'blank'];
    if (templateDef && templateDef.channels && templateDef.channels.length > 0) {
        showToast('Creating channels from template...', 'info');
        for (const ch of templateDef.channels) {
            await PlexiAPI.createChannel(result.id, {
                name: ch.name,
                channel_type: ch.channel_type,
                topic: ch.topic || null
            });
        }
    }

    showToast('Server created!', 'success');
    await loadServers();
    // The GET /servers response can lag behind the just-created membership
    // (backend cache/eventual consistency), so re-insert the new server if
    // loadServers didn't already include it. This keeps it visible in the rail.
    if (result && result.id) {
        const present = (AppState.servers || []).some(s => String(s.id) === String(result.id));
        if (!present) {
            AppState.servers = [...(AppState.servers || []), result];
        }
    }
    if (typeof renderServerList === 'function') await renderServerList();
    setTimeout(() => selectServer(result.id), 200);
    return result;
}

async function handleInviteCode(code) {
    if (!code) return;
    const inviteCode = code.replace(/.*\/invite\//, '').trim();
    try {
        const invite = await PlexiAPI.getInvite(inviteCode);
        if (invite.error) {
            let msg = 'Invalid or expired invite code';
            if (invite.error.message && invite.error.message.includes('expired')) msg = 'This invite has expired';
            if (invite.error.message && invite.error.message.includes('maximum uses')) msg = 'This invite has reached maximum uses';
            showToast(msg, 'error');
            return;
        }
        const isJoined = invite.server_id && AppState.servers.some(s => String(s.id) === String(invite.server_id));
        if (isJoined) {
            showToast('You are already a member of ' + (invite.server_name || 'this server') + '!', 'info');
            if (invite.server_id) selectServer(invite.server_id);
            return;
        }
        const confirmJoin = confirm('Join "' + (invite.server_name || 'this server') + '"?');
        if (confirmJoin) await joinServer(inviteCode);
    } catch (err) {
        console.error('Error handling invite:', err);
        showToast('Failed to process invite', 'error');
    }
}

// Export functions to window for access from app.js
window.loadServers = loadServers;
window.renderServerList = renderServerList;
window.selectServer = selectServer;
window.selectChannel = selectChannel;
window.joinServer = joinServer;
window.openServerSettings = openServerSettings;
window.createServer = createServer;
window.handleInviteCode = handleInviteCode;
window.refreshUnreadCounts = refreshUnreadCounts;
window.updateUnreadUI = updateUnreadUI;


// ==================== AutoMod Management ====================

let currentEditingRuleId = null;

async function loadServerAutomod(serverId) {
    const rulesList = document.getElementById('automod-rules-list');
    if (!rulesList) return;

    showElementLoading(rulesList, 'Loading rules...');
    resetAutomodEditor();

    // Ensure roles are loaded for the selector
    if (!AppState.roles || !AppState.roles[serverId]) {
        const rolesResult = await PlexiAPI.getRoles(serverId);
        if (!rolesResult.error) {
            AppState.roles = AppState.roles || {};
            AppState.roles[serverId] = rolesResult;
        }
    }

    populateAutomodRoleSelector(serverId);

    const result = await PlexiAPI.getServerAutomodRules(serverId);
    if (result.error) {
        rulesList.innerHTML = '<div class="error">Failed to load automod rules</div>';
        return;
    }

    renderAutomodRules(serverId, Array.isArray(result) ? result : []);
}

function renderAutomodRules(serverId, rules) {
    const rulesList = document.getElementById('automod-rules-list');
    if (!rulesList) return;
    
    if (!rules || rules.length === 0) {
        rulesList.innerHTML = '<div class="empty">No automod rules defined yet</div>';
        return;
    }
    
    let html = '<table class="settings-table"><thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Actions</th></tr></thead><tbody>';
    
    rules.forEach(rule => {
        html += `
            <tr data-rule-id="${escapeAttribute(rule.id)}">
                <td><strong>${escapeHtml(rule.name)}</strong></td>
                <td><span class="badge">${escapeHtml(rule.rule_type)}</span></td>
                <td><span class="status-dot ${rule.enabled ? 'active' : 'inactive'}"></span> ${rule.enabled ? 'Enabled' : 'Disabled'}</td>
                <td>
                    <div class="table-actions">
                        <button class="btn btn-secondary btn-sm edit-rule-btn">Edit</button>
                        <button class="btn btn-danger btn-sm delete-rule-btn">Delete</button>
                    </div>
                </td>
            </tr>
        `;
    });
    
    html += '</tbody></table>';
    rulesList.innerHTML = html;

    // Add event listeners (avoid onclick for CSP)
    rulesList.querySelectorAll('.edit-rule-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const row = e.target.closest('tr');
            const ruleId = row.dataset.ruleId;
            editAutomodRule(serverId, ruleId);
        });
    });

    rulesList.querySelectorAll('.delete-rule-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const row = e.target.closest('tr');
            const ruleId = row.dataset.ruleId;
            deleteAutomodRule(serverId, ruleId);
        });
    });
}

function populateAutomodRoleSelector(serverId) {
    const list = document.getElementById('automod-applied-roles-list');
    if (!list) return;
    
    const roles = (AppState.roles && AppState.roles[serverId]) || [];
    if (roles.length === 0) {
        list.innerHTML = '<p class="settings-hint">No roles found.</p>';
        return;
    }
    
    list.innerHTML = roles.map(role => {
        const roleColor = typeof role.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(role.color)
            ? role.color
            : 'var(--text-muted)';
        return `
        <label class="checkbox-label">
            <input type="checkbox" class="automod-role-check" value="${role.id}">
            <span class="role-pill-mini" style="border-left: 3px solid ${roleColor}">${escapeHtml(role.name)}</span>
        </label>
    `;
    }).join('');
}

function updateAutomodConfigVisibility(ruleType) {
    const sectionMap = {
        keyword: 'automod-config-keyword',
        regex: 'automod-config-regex',
        message_spam: 'automod-config-message-spam',
        mention_spam: 'automod-config-mention-spam',
        invite_links: 'automod-config-invite-links',
        external_links: 'automod-config-external-links',
        caps_percentage: 'automod-config-caps',
        mass_emoji: 'automod-config-emoji',
        repeated_chars: 'automod-config-repeated',
        ai_moderation: 'automod-config-ai'
    };

    Object.values(sectionMap).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    const activeId = sectionMap[ruleType];
    if (activeId) {
        const activeEl = document.getElementById(activeId);
        if (activeEl) activeEl.classList.remove('hidden');
    }

    const regexButton = document.getElementById('open-regex-builder-btn');
    if (regexButton) {
        regexButton.classList.toggle('hidden', ruleType !== 'regex');
    }
}

function resetAutomodEditor() {
    currentEditingRuleId = null;
    const title = document.getElementById('automod-editor-title');
    if (title) title.textContent = 'Create Rule';
    
    const nameInput = document.getElementById('automod-rule-name');
    if (nameInput) nameInput.value = '';
    
    const typeSelect = document.getElementById('automod-rule-type');
    if (typeSelect) typeSelect.value = 'keyword';
    
    const priorityInput = document.getElementById('automod-rule-priority');
    if (priorityInput) priorityInput.value = '0';
    
    const keywordsInput = document.getElementById('automod-keywords');
    if (keywordsInput) keywordsInput.value = '';
    
    const regexInput = document.getElementById('automod-regex');
    if (regexInput) regexInput.value = '';
    
    const severitySelect = document.getElementById('automod-rule-severity');
    if (severitySelect) severitySelect.value = 'medium';
    
    const enabledCheck = document.getElementById('automod-rule-enabled');
    if (enabledCheck) enabledCheck.checked = true;
    
    const checkAllCheck = document.getElementById('automod-rule-check-all');
    if (checkAllCheck) checkAllCheck.checked = false;
    
    const kwCaseCheck = document.getElementById('automod-keyword-case');
    if (kwCaseCheck) kwCaseCheck.checked = false;
    
    const kwWholeCheck = document.getElementById('automod-keyword-whole');
    if (kwWholeCheck) kwWholeCheck.checked = true;
    
    const rxCaseCheck = document.getElementById('automod-regex-case');
    if (rxCaseCheck) rxCaseCheck.checked = false;
    
    const rxMultilineCheck = document.getElementById('automod-regex-multiline');
    if (rxMultilineCheck) rxMultilineCheck.checked = false;

    const spamMaxMessages = document.getElementById('automod-spam-max-messages');
    if (spamMaxMessages) spamMaxMessages.value = '5';
    const spamWindowSeconds = document.getElementById('automod-spam-window-seconds');
    if (spamWindowSeconds) spamWindowSeconds.value = '5';
    const spamDuplicateThreshold = document.getElementById('automod-spam-duplicate-threshold');
    if (spamDuplicateThreshold) spamDuplicateThreshold.value = '3';
    const spamSimilarityThreshold = document.getElementById('automod-spam-similarity-threshold');
    if (spamSimilarityThreshold) spamSimilarityThreshold.value = '0.9';

    const mentionMaxUsers = document.getElementById('automod-mention-max-users');
    if (mentionMaxUsers) mentionMaxUsers.value = '5';
    const mentionMaxRoles = document.getElementById('automod-mention-max-roles');
    if (mentionMaxRoles) mentionMaxRoles.value = '3';
    const mentionMaxTotal = document.getElementById('automod-mention-max-total');
    if (mentionMaxTotal) mentionMaxTotal.value = '10';
    const mentionBlockEveryone = document.getElementById('automod-mention-block-everyone');
    if (mentionBlockEveryone) mentionBlockEveryone.checked = false;
    const mentionUniqueOnly = document.getElementById('automod-mention-unique-only');
    if (mentionUniqueOnly) mentionUniqueOnly.checked = false;

    const inviteBlockAll = document.getElementById('automod-invite-block-all');
    if (inviteBlockAll) inviteBlockAll.checked = true;
    const inviteAllowedCodes = document.getElementById('automod-invite-allowed-codes');
    if (inviteAllowedCodes) inviteAllowedCodes.value = '';
    const inviteCodeLength = document.getElementById('automod-invite-code-length');
    if (inviteCodeLength) inviteCodeLength.value = '8';
    const invitePattern = document.getElementById('automod-invite-pattern');
    if (invitePattern) invitePattern.value = '';

    const externalMode = document.getElementById('automod-external-mode');
    if (externalMode) externalMode.value = 'blacklist';
    const externalBlockAll = document.getElementById('automod-external-block-all');
    if (externalBlockAll) externalBlockAll.checked = false;
    const externalWhitelist = document.getElementById('automod-external-whitelist');
    if (externalWhitelist) externalWhitelist.value = '';
    const externalBlacklist = document.getElementById('automod-external-blacklist');
    if (externalBlacklist) externalBlacklist.value = '';

    const capsMaxPercentage = document.getElementById('automod-caps-max-percentage');
    if (capsMaxPercentage) capsMaxPercentage.value = '70';
    const capsMinLength = document.getElementById('automod-caps-min-length');
    if (capsMinLength) capsMinLength.value = '10';
    const capsIgnoreCommands = document.getElementById('automod-caps-ignore-commands');
    if (capsIgnoreCommands) capsIgnoreCommands.checked = true;

    const emojiMaxCount = document.getElementById('automod-emoji-max-count');
    if (emojiMaxCount) emojiMaxCount.value = '10';
    const emojiMaxPercentage = document.getElementById('automod-emoji-max-percentage');
    if (emojiMaxPercentage) emojiMaxPercentage.value = '50';
    const emojiMinLength = document.getElementById('automod-emoji-min-length');
    if (emojiMinLength) emojiMinLength.value = '5';
    const emojiCountCustom = document.getElementById('automod-emoji-count-custom');
    if (emojiCountCustom) emojiCountCustom.checked = true;
    const emojiCountUnicode = document.getElementById('automod-emoji-count-unicode');
    if (emojiCountUnicode) emojiCountUnicode.checked = true;

    const repeatedMaxRepeats = document.getElementById('automod-repeated-max-repeats');
    if (repeatedMaxRepeats) repeatedMaxRepeats.value = '5';
    const repeatedMinOccurrences = document.getElementById('automod-repeated-min-occurrences');
    if (repeatedMinOccurrences) repeatedMinOccurrences.value = '3';
    const repeatedIgnoreWhitespace = document.getElementById('automod-repeated-ignore-whitespace');
    if (repeatedIgnoreWhitespace) repeatedIgnoreWhitespace.checked = true;
    const repeatedIgnoreNumbers = document.getElementById('automod-repeated-ignore-numbers');
    if (repeatedIgnoreNumbers) repeatedIgnoreNumbers.checked = false;

    const aiBackend = document.getElementById('automod-ai-backend');
    if (aiBackend) aiBackend.value = 'shieldstral';
    const aiScoreThreshold = document.getElementById('automod-ai-score-threshold');
    if (aiScoreThreshold) aiScoreThreshold.value = '';
    const aiCategories = document.getElementById('automod-ai-categories');
    if (aiCategories) aiCategories.value = '';
    
    // Reset timeout config
    const timeoutDuration = document.getElementById('automod-timeout-duration');
    if (timeoutDuration) timeoutDuration.value = '300';
    const timeoutReason = document.getElementById('automod-timeout-reason');
    if (timeoutReason) timeoutReason.value = '';
    const timeoutPanel = document.getElementById('automod-timeout-config');
    if (timeoutPanel) timeoutPanel.classList.add('hidden');

    // Reset applied roles
    document.querySelectorAll('.automod-role-check').forEach(cb => {
        cb.checked = false;
    });
    
    // Reset actions
    document.querySelectorAll('.automod-action-check').forEach(cb => {
        cb.checked = (cb.value === 'delete_message' || cb.value === 'alert_moderators');
    });
    
    updateAutomodConfigVisibility('keyword');
    
    const editorSection = document.getElementById('automod-editor-section');
    if (editorSection) editorSection.classList.add('hidden');
}

async function editAutomodRule(serverId, ruleId) {
    const result = await PlexiAPI.getServerAutomodRules(serverId);
    if (!Array.isArray(result)) return;
    
    const rule = result.find(r => String(r.id) === String(ruleId));
    if (!rule) return;
    
    currentEditingRuleId = ruleId;
    document.getElementById('automod-editor-title').textContent = 'Edit Rule: ' + rule.name;
    document.getElementById('automod-rule-name').value = rule.name;
    document.getElementById('automod-rule-type').value = rule.rule_type;
    document.getElementById('automod-rule-priority').value = rule.priority;
    document.getElementById('automod-rule-enabled').checked = rule.enabled;
    document.getElementById('automod-rule-check-all').checked = rule.check_all;
    
    // Roles
    const appliedRoles = (rule.applied_roles || []).map(String);
    document.querySelectorAll('.automod-role-check').forEach(cb => {
        cb.checked = appliedRoles.includes(String(cb.value));
    });
    
    const severitySelect = document.getElementById('automod-rule-severity');
    if (severitySelect) severitySelect.value = 'medium';

    if (rule.rule_type === 'keyword') {
        document.getElementById('automod-keywords').value = (rule.config.keywords || []).join(', ');
        document.getElementById('automod-keyword-case').checked = !!rule.config.case_sensitive;
        document.getElementById('automod-keyword-whole').checked = !!rule.config.whole_word;
    } else if (rule.rule_type === 'regex') {
        const patterns = (rule.config.patterns || []).map(p => p.pattern).join('\n');
        document.getElementById('automod-regex').value = patterns;
        const first = rule.config.patterns?.[0] || {};
        document.getElementById('automod-regex-case').checked = !!first.case_sensitive;
        document.getElementById('automod-regex-multiline').checked = !!first.multiline;
        if (severitySelect && first.severity) severitySelect.value = first.severity;
    } else if (rule.rule_type === 'message_spam') {
        document.getElementById('automod-spam-max-messages').value = rule.config.max_messages ?? 5;
        document.getElementById('automod-spam-window-seconds').value = rule.config.window_seconds ?? 5;
        document.getElementById('automod-spam-duplicate-threshold').value = rule.config.duplicate_threshold ?? 3;
        document.getElementById('automod-spam-similarity-threshold').value = rule.config.similarity_threshold ?? 0.9;
    } else if (rule.rule_type === 'mention_spam') {
        document.getElementById('automod-mention-max-users').value = rule.config.max_user_mentions ?? 5;
        document.getElementById('automod-mention-max-roles').value = rule.config.max_role_mentions ?? 3;
        document.getElementById('automod-mention-max-total').value = rule.config.max_total_mentions ?? 10;
        document.getElementById('automod-mention-block-everyone').checked = !!rule.config.block_everyone;
        document.getElementById('automod-mention-unique-only').checked = !!rule.config.count_unique_only;
    } else if (rule.rule_type === 'invite_links') {
        document.getElementById('automod-invite-block-all').checked = rule.config.block_all ?? true;
        document.getElementById('automod-invite-allowed-codes').value = (rule.config.allowed_codes || []).join(', ');
        document.getElementById('automod-invite-code-length').value = rule.config.code_length ?? 8;
        document.getElementById('automod-invite-pattern').value = rule.config.pattern ?? '';
    } else if (rule.rule_type === 'external_links') {
        document.getElementById('automod-external-mode').value = rule.config.mode ?? 'blacklist';
        document.getElementById('automod-external-block-all').checked = !!rule.config.block_all;
        document.getElementById('automod-external-whitelist').value = (rule.config.whitelist || []).join(', ');
        document.getElementById('automod-external-blacklist').value = (rule.config.blacklist || []).join(', ');
    } else if (rule.rule_type === 'caps_percentage') {
        document.getElementById('automod-caps-max-percentage').value = rule.config.max_percentage ?? 70;
        document.getElementById('automod-caps-min-length').value = rule.config.min_length ?? 10;
        document.getElementById('automod-caps-ignore-commands').checked = rule.config.ignore_commands ?? true;
    } else if (rule.rule_type === 'mass_emoji') {
        document.getElementById('automod-emoji-max-count').value = rule.config.max_emoji ?? 10;
        document.getElementById('automod-emoji-max-percentage').value = rule.config.max_percentage ?? 50;
        document.getElementById('automod-emoji-min-length').value = rule.config.min_length ?? 5;
        document.getElementById('automod-emoji-count-custom').checked = rule.config.count_custom ?? true;
        document.getElementById('automod-emoji-count-unicode').checked = rule.config.count_unicode ?? true;
    } else if (rule.rule_type === 'repeated_chars') {
        document.getElementById('automod-repeated-max-repeats').value = rule.config.max_repeats ?? 5;
        document.getElementById('automod-repeated-min-occurrences').value = rule.config.min_occurrences ?? 3;
        document.getElementById('automod-repeated-ignore-whitespace').checked = rule.config.ignore_whitespace ?? true;
        document.getElementById('automod-repeated-ignore-numbers').checked = !!rule.config.ignore_numbers;
    } else if (rule.rule_type === 'ai_moderation') {
        document.getElementById('automod-ai-backend').value = rule.config.backend ?? 'shieldstral';
        document.getElementById('automod-ai-score-threshold').value = rule.config.score_threshold ?? '';
        document.getElementById('automod-ai-categories').value = (rule.config.categories || []).join(', ');
        if (severitySelect && rule.config.severity) severitySelect.value = rule.config.severity;
    }

    updateAutomodConfigVisibility(rule.rule_type);
    
    // Actions
    const actionTypes = rule.actions.map(a => a.action_type);
    document.querySelectorAll('.automod-action-check').forEach(cb => {
        cb.checked = actionTypes.includes(cb.value);
    });

    const timeoutAction = rule.actions.find(a => a.action_type === 'timeout_user');
    const timeoutConfig = document.getElementById('automod-timeout-config');
    if (timeoutAction) {
        if (timeoutConfig) timeoutConfig.classList.remove('hidden');
        const durationInput = document.getElementById('automod-timeout-duration');
        if (durationInput) durationInput.value = timeoutAction.duration_seconds || 300;
        const reasonInput = document.getElementById('automod-timeout-reason');
        if (reasonInput) reasonInput.value = timeoutAction.reason || '';
    } else {
        if (timeoutConfig) timeoutConfig.classList.add('hidden');
    }
    
    document.getElementById('automod-editor-section').classList.remove('hidden');
    document.getElementById('automod-editor-section').scrollIntoView({ behavior: 'smooth' });
}

async function saveAutomodRule(serverId) {
    const name = document.getElementById('automod-rule-name').value.trim();
    const ruleType = document.getElementById('automod-rule-type').value;
    
    if (!name) {
        showToast('Rule name is required', 'error');
        return;
    }
    
    const config = {};
    const getOptionalInt = (value, label, min) => {
        if (value === '' || value === null || value === undefined) return null;
        const parsed = parseInt(value, 10);
        if (!Number.isFinite(parsed)) {
            showToast(`${label} must be a number`, 'error');
            return undefined;
        }
        if (min !== null && parsed < min) {
            showToast(`${label} must be at least ${min}`, 'error');
            return undefined;
        }
        return parsed;
    };
    const getOptionalFloat = (value, label, min, max) => {
        if (value === '' || value === null || value === undefined) return null;
        const parsed = parseFloat(value);
        if (!Number.isFinite(parsed)) {
            showToast(`${label} must be a number`, 'error');
            return undefined;
        }
        if (min !== null && parsed < min) {
            showToast(`${label} must be at least ${min}`, 'error');
            return undefined;
        }
        if (max !== null && parsed > max) {
            showToast(`${label} must be at most ${max}`, 'error');
            return undefined;
        }
        return parsed;
    };

    if (ruleType === 'keyword') {
        config.keywords = document.getElementById('automod-keywords').value.split(',').map(s => s.trim()).filter(Boolean);
        config.case_sensitive = document.getElementById('automod-keyword-case').checked;
        config.whole_word = document.getElementById('automod-keyword-whole').checked;
        if (config.keywords.length === 0) {
            showToast('At least one keyword is required', 'error');
            return;
        }
    } else if (ruleType === 'regex') {
        const patterns = document.getElementById('automod-regex').value.split('\n').map(s => s.trim()).filter(Boolean);
        if (patterns.length === 0) {
            showToast('At least one regex pattern is required', 'error');
            return;
        }
        config.patterns = patterns.map(p => ({
            pattern: p,
            case_sensitive: document.getElementById('automod-regex-case').checked,
            multiline: document.getElementById('automod-regex-multiline').checked,
            severity: document.getElementById('automod-rule-severity').value
        }));
    } else if (ruleType === 'message_spam') {
        const maxMessages = getOptionalInt(document.getElementById('automod-spam-max-messages').value, 'Max Messages', 1);
        if (maxMessages === undefined) return;
        const windowSeconds = getOptionalInt(document.getElementById('automod-spam-window-seconds').value, 'Window Seconds', 1);
        if (windowSeconds === undefined) return;
        const duplicateThreshold = getOptionalInt(document.getElementById('automod-spam-duplicate-threshold').value, 'Duplicate Threshold', 1);
        if (duplicateThreshold === undefined) return;
        const similarityThreshold = getOptionalFloat(document.getElementById('automod-spam-similarity-threshold').value, 'Similarity Threshold', 0, 1);
        if (similarityThreshold === undefined) return;
        if (maxMessages !== null) config.max_messages = maxMessages;
        if (windowSeconds !== null) config.window_seconds = windowSeconds;
        if (duplicateThreshold !== null) config.duplicate_threshold = duplicateThreshold;
        if (similarityThreshold !== null) config.similarity_threshold = similarityThreshold;
    } else if (ruleType === 'mention_spam') {
        const maxUsers = getOptionalInt(document.getElementById('automod-mention-max-users').value, 'Max User Mentions', 0);
        if (maxUsers === undefined) return;
        const maxRoles = getOptionalInt(document.getElementById('automod-mention-max-roles').value, 'Max Role Mentions', 0);
        if (maxRoles === undefined) return;
        const maxTotal = getOptionalInt(document.getElementById('automod-mention-max-total').value, 'Max Total Mentions', 0);
        if (maxTotal === undefined) return;
        if (maxUsers !== null) config.max_user_mentions = maxUsers;
        if (maxRoles !== null) config.max_role_mentions = maxRoles;
        if (maxTotal !== null) config.max_total_mentions = maxTotal;
        config.block_everyone = document.getElementById('automod-mention-block-everyone').checked;
        config.count_unique_only = document.getElementById('automod-mention-unique-only').checked;
    } else if (ruleType === 'invite_links') {
        config.block_all = document.getElementById('automod-invite-block-all').checked;
        const allowedCodes = document.getElementById('automod-invite-allowed-codes').value.split(',').map(s => s.trim()).filter(Boolean);
        if (allowedCodes.length > 0) config.allowed_codes = allowedCodes;
        const codeLength = getOptionalInt(document.getElementById('automod-invite-code-length').value, 'Code Length', 1);
        if (codeLength === undefined) return;
        if (codeLength !== null) config.code_length = codeLength;
        const pattern = document.getElementById('automod-invite-pattern').value.trim();
        if (pattern) config.pattern = pattern;
    } else if (ruleType === 'external_links') {
        config.mode = document.getElementById('automod-external-mode').value;
        if (!['whitelist', 'blacklist'].includes(config.mode)) {
            showToast('Mode must be whitelist or blacklist', 'error');
            return;
        }
        config.block_all = document.getElementById('automod-external-block-all').checked;
        const whitelist = document.getElementById('automod-external-whitelist').value.split(',').map(s => s.trim()).filter(Boolean);
        const blacklist = document.getElementById('automod-external-blacklist').value.split(',').map(s => s.trim()).filter(Boolean);
        if (whitelist.length > 0) config.whitelist = whitelist;
        if (blacklist.length > 0) config.blacklist = blacklist;
    } else if (ruleType === 'caps_percentage') {
        const maxPercentage = getOptionalFloat(document.getElementById('automod-caps-max-percentage').value, 'Max Percentage', 0, 100);
        if (maxPercentage === undefined) return;
        const minLength = getOptionalInt(document.getElementById('automod-caps-min-length').value, 'Min Length', 1);
        if (minLength === undefined) return;
        if (maxPercentage !== null) config.max_percentage = maxPercentage;
        if (minLength !== null) config.min_length = minLength;
        config.ignore_commands = document.getElementById('automod-caps-ignore-commands').checked;
    } else if (ruleType === 'mass_emoji') {
        const maxEmoji = getOptionalInt(document.getElementById('automod-emoji-max-count').value, 'Max Emoji', 1);
        if (maxEmoji === undefined) return;
        const maxPercentage = getOptionalFloat(document.getElementById('automod-emoji-max-percentage').value, 'Max Percentage', 0, 100);
        if (maxPercentage === undefined) return;
        const minLength = getOptionalInt(document.getElementById('automod-emoji-min-length').value, 'Min Length', 1);
        if (minLength === undefined) return;
        if (maxEmoji !== null) config.max_emoji = maxEmoji;
        if (maxPercentage !== null) config.max_percentage = maxPercentage;
        if (minLength !== null) config.min_length = minLength;
        config.count_custom = document.getElementById('automod-emoji-count-custom').checked;
        config.count_unicode = document.getElementById('automod-emoji-count-unicode').checked;
    } else if (ruleType === 'repeated_chars') {
        const maxRepeats = getOptionalInt(document.getElementById('automod-repeated-max-repeats').value, 'Max Repeats', 2);
        if (maxRepeats === undefined) return;
        const minOccurrences = getOptionalInt(document.getElementById('automod-repeated-min-occurrences').value, 'Min Occurrences', 1);
        if (minOccurrences === undefined) return;
        if (maxRepeats !== null) config.max_repeats = maxRepeats;
        if (minOccurrences !== null) config.min_occurrences = minOccurrences;
        config.ignore_whitespace = document.getElementById('automod-repeated-ignore-whitespace').checked;
        config.ignore_numbers = document.getElementById('automod-repeated-ignore-numbers').checked;
    } else if (ruleType === 'ai_moderation') {
        config.backend = document.getElementById('automod-ai-backend').value;
        if (!['shieldstral', 'openai', 'perspective', 'custom'].includes(config.backend)) {
            showToast('AI backend must be shieldstral, openai, perspective, or custom', 'error');
            return;
        }
        const scoreThreshold = getOptionalFloat(document.getElementById('automod-ai-score-threshold').value, 'Score Threshold', 0, 1);
        if (scoreThreshold === undefined) return;
        if (scoreThreshold !== null) config.score_threshold = scoreThreshold;
        const categories = document.getElementById('automod-ai-categories').value.split(',').map(s => s.trim()).filter(Boolean);
        if (categories.length > 0) config.categories = categories;
        config.severity = document.getElementById('automod-rule-severity').value;
    }
    
    const actions = Array.from(document.querySelectorAll('.automod-action-check:checked')).map(cb => {
        const action = {
            action_type: cb.value,
            notify_user: true
        };
        
        if (cb.value === 'timeout_user') {
            const duration = parseInt(document.getElementById('automod-timeout-duration')?.value) || 300;
            const reason = document.getElementById('automod-timeout-reason')?.value || '';
            action.duration_seconds = duration;
            action.reason = reason;
        }
        
        return action;
    });

    const appliedRoles = Array.from(document.querySelectorAll('.automod-role-check:checked')).map(cb => cb.value);
    
    const data = {
        name,
        rule_type: ruleType,
        config,
        actions,
        applied_roles: appliedRoles,
        priority: parseInt(document.getElementById('automod-rule-priority').value) || 0,
        enabled: document.getElementById('automod-rule-enabled').checked,
        check_all: document.getElementById('automod-rule-check-all').checked
    };
    
    let result;
    if (currentEditingRuleId) {
        result = await PlexiAPI.updateAutomodRule(serverId, currentEditingRuleId, data);
    } else {
        result = await PlexiAPI.createAutomodRule(serverId, data);
    }
    
    if (result.error) {
        showToast('Failed to save rule: ' + result.error.message, 'error');
    } else {
        showToast('Automod rule saved!', 'success');
        loadServerAutomod(serverId);
    }
}

async function deleteAutomodRule(serverId, ruleId) {
    if (!confirm('Are you sure you want to delete this automod rule?')) return;
    
    const result = await PlexiAPI.deleteAutomodRule(serverId, ruleId);
    if (result.error) {
        showToast('Failed to delete rule: ' + result.error.message, 'error');
    } else {
        showToast('Rule deleted', 'success');
        loadServerAutomod(serverId);
    }
}

// ==================== Regex Builder/Tester ====================

function openRegexBuilder() {
    let modal = document.getElementById('regex-builder-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'regex-builder-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content" style="max-width: 500px;">
                <div class="modal-header">
                    <h2>Regex Tester (re2)</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="modal-body">
                    <div class="form-group">
                        <label>Regex Pattern</label>
                        <input type="text" id="test-regex-pattern" class="form-input" placeholder="^hello.*">
                    </div>
                    <div class="form-group">
                        <label>Test Content</label>
                        <textarea id="test-regex-content" class="form-input" rows="3" placeholder="Type something to test..."></textarea>
                    </div>
                    <div class="form-row">
                        <label class="checkbox-label"><input type="checkbox" id="test-regex-case"> Case Sensitive</label>
                        <label class="checkbox-label"><input type="checkbox" id="test-regex-multiline"> Multiline</label>
                    </div>
                    <div id="regex-test-result" class="settings-card hidden" style="margin-top: 15px; padding: 10px;">
                        <strong>Result:</strong> <span id="regex-test-status"></span>
                        <div id="regex-test-match" style="margin-top: 5px; font-family: monospace; font-size: 0.9em; word-break: break-all;"></div>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close>Close</button>
                    <button class="btn btn-primary" id="run-regex-test-btn">Test Pattern</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => modal.classList.add('hidden')));
        
        modal.querySelector('#run-regex-test-btn').addEventListener('click', testRegex);
    }
    
    // Pre-fill if there is something in the main regex box
    const mainRx = document.getElementById('automod-regex');
    if (mainRx && mainRx.value) {
        document.getElementById('test-regex-pattern').value = mainRx.value.split('\n')[0];
    }
    
    document.getElementById('regex-test-result').classList.add('hidden');
    modal.classList.remove('hidden');
}

function testRegex() {
    const pattern = document.getElementById('test-regex-pattern').value;
    const content = document.getElementById('test-regex-content').value;
    const caseSensitive = document.getElementById('test-regex-case').checked;
    const multiline = document.getElementById('test-regex-multiline').checked;
    
    const resultDiv = document.getElementById('regex-test-result');
    const statusSpan = document.getElementById('regex-test-status');
    const matchDiv = document.getElementById('regex-test-match');
    
    resultDiv.classList.remove('hidden');
    
    try {
        let flags = '';
        if (!caseSensitive) flags += 'i';
        if (multiline) flags += 'm';
        
        const re = new RegExp(pattern, flags);
        const match = re.exec(content);
        
        if (match) {
            statusSpan.textContent = 'MATCH FOUND';
            statusSpan.style.color = 'var(--success-color, #4caf50)';
            matchDiv.textContent = 'Matched: "' + match[0] + '"';
        } else {
            statusSpan.textContent = 'NO MATCH';
            statusSpan.style.color = 'var(--text-muted, #888)';
            matchDiv.textContent = '';
        }
    } catch (e) {
        statusSpan.textContent = 'INVALID REGEX';
        statusSpan.style.color = 'var(--danger-color, #f44336)';
        matchDiv.textContent = e.message;
    }
}

async function loadServerStickersForSettings(serverId) {
    const list = document.getElementById('server-sticker-list');
    const limitHint = document.getElementById('sticker-limit-hint');
    if (!list) return;

    showElementLoading(list, 'Loading stickers...');

    const result = await PlexiAPI.getServerStickers(serverId);
    if (result.error) {
        list.innerHTML = '<div class="error-message">Failed to load stickers</div>';
        return;
    }
    
    const packs = Array.isArray(result) ? result : [];
    const stickers = [];
    packs.forEach(pack => {
        if (pack.pack_type === 'server') {
             stickers.push(...pack.stickers);
        }
    });
    
    if (limitHint) {
        limitHint.textContent = `${stickers.length} / 50 slots used`;
    }
    
    if (stickers.length === 0) {
        list.innerHTML = '<div class="empty-state">No custom stickers yet</div>';
        return;
    }
    
    list.innerHTML = '';
    stickers.forEach(sticker => {
        const item = document.createElement('div');
        item.className = 'emoji-item'; 
        
        const img = document.createElement('img');
        img.src = sanitizeUrl(getAuthenticatedMediaUrl(sticker.url));
        img.alt = sticker.name;
        img.loading = 'lazy';
        
        const name = document.createElement('div');
        name.className = 'emoji-name';
        name.textContent = sticker.name;
        
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-emoji-btn';
        deleteBtn.innerHTML = '<i class="ph ph-trash"></i>';
        deleteBtn.title = 'Delete Sticker';
        deleteBtn.onclick = async (e) => {
            e.stopPropagation();
            if (confirm(`Delete sticker "${sticker.name}"?`)) {
                await PlexiAPI.deleteSticker(sticker.id);
                loadServerStickersForSettings(serverId);
            }
        };
        
        item.appendChild(img);
        item.appendChild(name);
        item.appendChild(deleteBtn);
        list.appendChild(item);
    });
}

/**
 * Plexichat Web Client - Server Bot Management Tab
 * Functions for managing bots in server settings.
 */

async function loadServerBots(serverId) {
    const list = document.getElementById("server-bots-list");
    const requestsList = document.getElementById("server-bot-requests-list");
    const appSelect = document.getElementById("bot-request-app-select");
    if (!list) return;

    showElementLoading(list, 'Loading bots...');

    const result = await PlexiAPI.getApprovedBots(serverId);
    if (result && !result.error) {
        renderServerBotsList(serverId, Array.isArray(result) ? result : []);
    } else {
        list.innerHTML = '<div class="error">Failed to load bots</div>';
    }

    if (requestsList) {
        const requestsResult = await PlexiAPI.getBotRequests(serverId);
        if (requestsResult && !requestsResult.error) {
            renderBotRequestsList(serverId, Array.isArray(requestsResult) ? requestsResult : []);
        }
    }

    if (appSelect) {
        const dirResult = await PlexiAPI.getBotDirectory();
        const botList = dirResult && !dirResult.error
            ? (dirResult.bot_list || dirResult.bots || [])
            : [];
        if (botList.length > 0) {
            appSelect.innerHTML = '<option value="">Select an application...</option>' +
                botList.map(function(bot) {
                    return '<option value="' + String(bot.id) + '">' + escapeHtml(bot.name || 'Unknown') + '</option>';
                }).join('');
        }
    }
}

function renderServerBotsList(serverId, bots) {
    const list = document.getElementById("server-bots-list");
    if (!list) return;

    if (!bots.length) {
        list.innerHTML = '<div class="empty-state">No bots approved for this server.</div>';
        return;
    }

    list.innerHTML = bots.map(function(bot) {
        const disabled = bot.status === 'disabled';
        const statusClass = disabled ? 'status-disabled' : 'status-active';
        return '<div class="bot-item" data-app-id="' + String(bot.application_id) + '">' +
            '<div class="bot-info">' +
                '<span class="bot-name">' + escapeHtml(bot.app_name || bot.bot_name || 'Unknown Bot') + '</span>' +
                '<span class="bot-status ' + statusClass + '">' + escapeHtml(bot.status || 'unknown') + '</span>' +
            '</div>' +
            '<div class="bot-actions">' +
                '<button class="btn btn-small btn-secondary remove-bot-btn">Remove</button>' +
            '</div>' +
        '</div>';
    }).join('');

    list.querySelectorAll('.remove-bot-btn').forEach(function(btn) {
        btn.addEventListener('click', async function() {
            const appId = btn.closest('.bot-item').dataset.appId;
            if (confirm('Remove this bot from the server?')) {
                const result = await PlexiAPI.removeApprovedBot(serverId, appId);
                if (result && result.error) {
                    showToast('Failed to remove bot', 'error');
                } else {
                    showToast('Bot removed', 'success');
                    loadServerBots(serverId);
                }
            }
        });
    });
}

function renderBotRequestsList(serverId, requests) {
    const list = document.getElementById("server-bot-requests-list");
    if (!list) return;

    if (!requests.length) {
        list.innerHTML = '<div class="empty-state">No pending requests.</div>';
        return;
    }

    list.innerHTML = requests.map(function(req) {
        return '<div class="bot-request-item" data-req-id="' + String(req.id) + '">' +
            '<div class="request-info">' +
                '<span class="request-app-name">' + escapeHtml(String(req.application_id)) + '</span>' +
                '<span class="request-reason">' + (req.reason ? escapeHtml(req.reason) : 'No reason') + '</span>' +
                '<span class="request-status">' + escapeHtml(req.status || 'pending') + '</span>' +
            '</div>' +
            '<div class="request-actions">' +
                '<button class="btn btn-small btn-success approve-request-btn">Approve</button>' +
                '<button class="btn btn-small btn-danger deny-request-btn">Deny</button>' +
            '</div>' +
        '</div>';
    }).join('');

    list.querySelectorAll('.approve-request-btn').forEach(function(btn) {
        btn.addEventListener('click', async function() {
            const reqId = btn.closest('.bot-request-item').dataset.reqId;
            const result = await PlexiAPI.reviewBotRequest(serverId, reqId, true, '');
            if (result && result.error) {
                showToast('Failed to approve request', 'error');
            } else {
                showToast('Request approved', 'success');
                loadServerBots(serverId);
            }
        });
    });

    list.querySelectorAll('.deny-request-btn').forEach(function(btn) {
        btn.addEventListener('click', async function() {
            const reqId = btn.closest('.bot-request-item').dataset.reqId;
            const result = await PlexiAPI.reviewBotRequest(serverId, reqId, false, 'Denied by admin');
            if (result && result.error) {
                showToast('Failed to deny request', 'error');
            } else {
                showToast('Request denied', 'success');
                loadServerBots(serverId);
            }
        });
    });
}
// === Bot Request Button Handler ===

document.addEventListener('click', async function(e) {
    var btn = e.target.closest('#request-bot-btn');
    if (!btn) return;

    var appSelect = document.getElementById('bot-request-app-select');
    var reasonInput = document.getElementById('bot-request-reason');
    var resultDiv = document.getElementById('bot-request-result');

    if (!appSelect || !appSelect.value) {
        if (resultDiv) resultDiv.textContent = 'Please select an application.';
        return;
    }

    btn.disabled = true;
    btn.dataset.originalText = 'Request Bot';
    btn.innerHTML = renderSpinner('xs') + ' Requesting...';

    try {
        var serverId = AppState.currentServer ? AppState.currentServer.id : null;
        if (!serverId) {
            if (resultDiv) resultDiv.textContent = 'Could not determine server.';
            btn.disabled = false;
            btn.textContent = 'Request Bot';
            return;
        }

        var result = await PlexiAPI.createBotRequest(serverId, appSelect.value, reasonInput ? reasonInput.value : '');
        if (result && result.error) {
            if (resultDiv) resultDiv.textContent = 'Error: ' + (result.error.message || 'Failed to create request');
        } else {
            if (resultDiv) resultDiv.textContent = 'Request submitted successfully!';
            if (reasonInput) reasonInput.value = '';
            if (typeof loadServerBots === 'function') {
                loadServerBots(serverId);
            }
        }
    } catch (err) {
        if (resultDiv) resultDiv.textContent = 'Error: ' + err.message;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Request Bot';
    }
});

window.showServerHeaderMenu = showServerHeaderMenu;
window.showHomeHeaderMenu = showHomeHeaderMenu;
window.handleServerCreate = handleServerCreate;
window.handleServerUpdate = handleServerUpdate;
window.handleServerDelete = handleServerDelete;

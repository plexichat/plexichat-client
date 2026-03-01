/**
 * PlexiChat Friend/Relationship Management
 */

/**
 * Initialize friend modal tabs
 */
function initFriendModalTabs() {
    const tabs = document.querySelectorAll('.friend-tab');
    const tabContents = document.querySelectorAll('.friend-tab-content');
    
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            
            tab.classList.add('active');
            const tabId = tab.dataset.tab;
            
            if (tabId === 'search') {
                document.getElementById('friend-search-tab')?.classList.add('active');
                QRScanner.stop();
            } else if (tabId === 'scan') {
                document.getElementById('friend-scan-tab')?.classList.add('active');
            } else if (tabId === 'qr') {
                document.getElementById('friend-qr-tab')?.classList.add('active');
                generateFriendQRCode();
                QRScanner.stop();
            }
        });
    });
    
    // Initialize QR scanner buttons
    document.getElementById('start-qr-scanner')?.addEventListener('click', () => QRScanner.start());
    document.getElementById('stop-qr-scanner')?.addEventListener('click', () => QRScanner.stop());
}

/**
 * QR Code Scanner for adding friends
 */
const QRScanner = {
    stream: null,
    scanning: false,
    animationFrame: null,
    
    async start() {
        const video = document.getElementById('qr-scanner-video');
        const statusEl = document.getElementById('qr-scanner-status');
        const errorEl = document.getElementById('qr-scanner-error');
        const startBtn = document.getElementById('start-qr-scanner');
        const stopBtn = document.getElementById('stop-qr-scanner');
        
        if (!video || this.scanning) return;
        
        errorEl.textContent = '';
        statusEl.innerHTML = '<span class="status-text">Starting camera...</span>';
        
        try {
            // Request camera access
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' }
            });
            
            video.srcObject = this.stream;
            await video.play();
            
            this.scanning = true;
            startBtn?.classList.add('hidden');
            stopBtn?.classList.remove('hidden');
            statusEl.innerHTML = '<span class="status-text">Point camera at a QR code</span>';
            
            // Start scanning
            this.scan();
        } catch (err) {
            console.error('Camera access error:', err);
            errorEl.textContent = 'Could not access camera. Please allow camera permissions.';
            statusEl.innerHTML = '<span class="status-text">Camera access denied</span>';
            statusEl.classList.add('error');
        }
    },
    
    stop() {
        const video = document.getElementById('qr-scanner-video');
        const statusEl = document.getElementById('qr-scanner-status');
        const startBtn = document.getElementById('start-qr-scanner');
        const stopBtn = document.getElementById('stop-qr-scanner');
        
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
        
        const video = document.getElementById('qr-scanner-video');
        if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
            return;
        }
        
        // Create canvas for image processing
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        
        // Get image data
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        
        // Try to decode QR code using jsQR library if available
        if (typeof jsQR !== 'undefined') {
            const code = jsQR(imageData.data, imageData.width, imageData.height);
            if (code) {
                this.handleQRCode(code.data);
                return;
            }
        } else {
            // Fallback: Try to use BarcodeDetector API if available
            if ('BarcodeDetector' in window) {
                this.scanWithBarcodeDetector(video);
                return;
            }
        }
        
        // Continue scanning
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
        
        // Continue scanning
        if (this.scanning) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
        }
    },
    
    handleQRCode(data) {
        const statusEl = document.getElementById('qr-scanner-status');
        const errorEl = document.getElementById('qr-scanner-error');
        
        console.log('QR Code detected:', data);
        
        // Check if it's a valid friend add URL
        const friendMatch = data.match(/\/add-friend\/(\d+)/);
        if (friendMatch) {
            const userId = friendMatch[1];
            
            // Check if trying to add self
            if (String(userId) === String(AppState.currentUser?.id)) {
                errorEl.textContent = "You can't add yourself as a friend!";
                statusEl.classList.add('error');
                this.stop();
                return;
            }
            
            statusEl.innerHTML = '<span class="status-text">✓ QR Code detected! Sending friend request...</span>';
            statusEl.classList.add('success');
            
            // Stop scanning
            this.stop();
            
            // Send friend request
            sendFriendRequest(userId).then(() => {
                // Close modal after successful request
                closeModal('add-friend-modal');
            });
        } else {
            errorEl.textContent = 'Invalid QR code. Please scan a Plexichat friend QR code.';
            statusEl.classList.add('error');
            
            // Continue scanning after a brief pause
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

// Stop scanner when modal is closed
document.addEventListener('click', (e) => {
    if (e.target.matches('[data-close]') || e.target.matches('.modal-overlay')) {
        QRScanner.stop();
    }
});

/**
 * Generate QR code for adding current user as friend
 */
function generateFriendQRCode() {
    const qrContainer = document.getElementById('friend-qr-code');
    const usernameEl = document.getElementById('qr-username');
    
    if (!qrContainer || !AppState.currentUser) return;
    
    // Build a friend add URL with user ID
    const baseUrl = window.location.origin;
    const friendUrl = `${baseUrl}/add-friend/${AppState.currentUser.id}`;
    
    // Use QR Server API to generate QR code
    const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=180x180&data=${encodeURIComponent(friendUrl)}`;
    
    qrContainer.innerHTML = `
        <img src="${qrApiUrl}" alt="Friend QR Code" class="qr-code-image" loading="lazy">
        <p class="qr-code-hint">Others can scan this to add you</p>
    `;
    
    if (usernameEl) {
        usernameEl.textContent = `@${AppState.currentUser.username}`;
    }
}

// Initialize tabs when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    initFriendModalTabs();
});

async function loadRelationships() {
    // Load from cache first if not already populated
    if (AppState.relationships.length === 0) {
        const cached = await getCachedRelationships();
        if (cached.length > 0) {
            AppState.relationships = cached;
            // If we are currently on the home screen, render them immediately
            if (!AppState.currentServer) {
                renderFriendsList();
            }
        }
    }

    const result = await PlexiAPI.getRelationships();
    if (result.error) {
        if (AppState.relationships.length === 0) {
            showToast('Failed to load relationships', 'error');
        }
        return;
    }
    
    AppState.relationships = Array.isArray(result) ? result : [];
    await cacheRelationships(AppState.relationships);
    
    // Only re-render if we are on the home screen
    if (!AppState.currentServer) {
        renderFriendsList();
    }
}

async function loadFriendsList() {
    await loadRelationships();
    renderFriendsList();
}

function renderFriendsList() {
    const list = document.getElementById('channel-list');
    if (!list) return;
    
    // Ensure Add Friend button exists
    let addFriendBtn = list.querySelector('.add-friend-btn');
    if (!addFriendBtn) {
        addFriendBtn = document.createElement('div');
        addFriendBtn.className = 'channel-item add-friend-btn';
        addFriendBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
            <span>Add Friend</span>
        `;
        addFriendBtn.title = 'Send a friend request';
        addFriendBtn.addEventListener('click', () => openModal('add-friend-modal'));
        list.prepend(addFriendBtn);
    }

    // Ensure Self Item exists
    if (AppState.currentUser) {
        let selfItem = list.querySelector('.channel-item.self-item');
        if (!selfItem) {
            selfItem = createSelfItem();
            if (addFriendBtn.nextSibling) {
                list.insertBefore(selfItem, addFriendBtn.nextSibling);
            } else {
                list.appendChild(selfItem);
            }
        } else {
            // Update active state
            if (AppState.currentChannel?.channel_type === 'notes') {
                selfItem.classList.add('active');
            } else {
                selfItem.classList.remove('active');
            }
        }
    }

    // Filter and Deduplicate
    const otherRelationships = AppState.relationships.filter(r => String(r.user_id) !== String(AppState.currentUser?.id));
    const seenUserIds = new Set();
    const uniqueRelationships = otherRelationships.filter(r => {
        const uniqueKey = `${r.user_id}-${r.status}`;
        if (seenUserIds.has(uniqueKey)) return false;
        seenUserIds.add(uniqueKey);
        return true;
    });

    // Group by status
    const pendingIncoming = uniqueRelationships.filter(r => r.status === 'pending_incoming');
    const pendingOutgoing = uniqueRelationships.filter(r => r.status === 'pending_outgoing');
    const friends = uniqueRelationships.filter(r => r.status === 'friend');
    const blocked = uniqueRelationships.filter(r => r.status === 'blocked');

    // Helper to reconcile a section
    const reconcileSection = (title, items, sectionClass, createFn) => {
        let sectionHeader = list.querySelector(`.channel-category.${sectionClass}`);
        if (items.length > 0) {
            if (!sectionHeader) {
                sectionHeader = document.createElement('div');
                sectionHeader.className = `channel-category ${sectionClass}`;
                sectionHeader.innerHTML = `<span>${title} — ${items.length}</span>`;
                list.appendChild(sectionHeader);
            } else {
                sectionHeader.innerHTML = `<span>${title} — ${items.length}</span>`;
                // Move to end to maintain order
                list.appendChild(sectionHeader);
            }

            items.forEach(r => {
                let item = list.querySelector(`.channel-item[data-relationship-id="${r.id}"]`);
                if (!item) {
                    item = createFn ? createFn(r) : createRelationshipItem(r);
                    list.appendChild(item);
                } else {
                    // Move to correct position
                    list.appendChild(item);
                }
            });
        } else if (sectionHeader) {
            sectionHeader.remove();
        }
    };

    // Remove stale items
    const validIds = new Set(uniqueRelationships.map(r => String(r.id)));
    list.querySelectorAll('.channel-item[data-relationship-id]').forEach(el => {
        if (!validIds.has(el.dataset.relationshipId)) {
            el.remove();
        }
    });

    reconcileSection('Incoming Requests', pendingIncoming, 'req-in', typeof createFriendRequestItem !== 'undefined' ? createFriendRequestItem : createRelationshipItem);
    reconcileSection('Outgoing Requests', pendingOutgoing, 'req-out', typeof createOutgoingRequestItem !== 'undefined' ? createOutgoingRequestItem : createRelationshipItem);
    reconcileSection('Direct Messages', friends, 'dms');
    reconcileSection('Blocked', blocked, 'blocked');
}
    
    const friends = deduplicateRelationships(otherRelationships.filter(r => r.status === 'friend'));
    if (friends.length > 0) {
        const header = document.createElement('div');
        header.className = 'channel-category';
        header.innerHTML = `<span>Friends — ${friends.length}</span>`;
        list.appendChild(header);
        
        friends.forEach(rel => {
            list.appendChild(createFriendItem(rel));
        });
    }
    
    const blocked = deduplicateRelationships(otherRelationships.filter(r => r.status === 'blocked'));
    if (blocked.length > 0) {
        const header = document.createElement('div');
        header.className = 'channel-category';
        header.innerHTML = `<span>Blocked — ${blocked.length}</span>`;
        list.appendChild(header);
        
        blocked.forEach(rel => {
            list.appendChild(createBlockedItem(rel));
        });
    }
    
    if (otherRelationships.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.innerHTML = '<p>No friends yet. Add some!</p>';
        list.appendChild(empty);
    }
}

function createFriendRequestItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item friend-request';
    item.dataset.userId = rel.user_id;
    
    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const messageHtml = rel.message ? `<span class="friend-request-message">"${escapeHtml(rel.message)}"</span>` : '';
    const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(displayName) : displayName.charAt(0).toUpperCase();
    
    item.innerHTML = `
        <div class="friend-avatar" style="background: ${getAvatarColor(rel.user_id)}">
            <span class="avatar-initials">${initials}</span>
        </div>
        <div class="friend-info">
            <span class="friend-name">${escapeHtml(displayName)}</span>
            <span class="friend-status">Incoming friend request</span>
            ${messageHtml}
        </div>
        <div class="friend-actions">
            <button class="btn-accept" title="Accept">✓</button>
            <button class="btn-decline" title="Decline">✕</button>
        </div>
    `;
    
    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);
    
    item.querySelector('.btn-accept').addEventListener('click', (e) => {
        e.stopPropagation();
        acceptFriendRequest(rel.user_id);
    });
    
    item.querySelector('.btn-decline').addEventListener('click', (e) => {
        e.stopPropagation();
        declineFriendRequest(rel.user_id);
    });
    
    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }
    
    return item;
}

function createOutgoingRequestItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.dataset.userId = rel.user_id;
    
    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(displayName) : displayName.charAt(0).toUpperCase();
    
    item.innerHTML = `
        <div class="friend-avatar" style="background: ${getAvatarColor(rel.user_id)}">
            <span class="avatar-initials">${initials}</span>
        </div>
        <div class="friend-info">
            <span class="friend-name">${escapeHtml(displayName)}</span>
            <span class="friend-status">Outgoing friend request</span>
        </div>
        <div class="friend-buttons">
            <button class="icon-btn cancel-btn" title="Cancel Request">✕</button>
        </div>
    `;
    
    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);
    
    item.querySelector('.cancel-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        cancelFriendRequest(rel.user_id);
    });
    
    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }
    
    return item;
}

function createFriendItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.dataset.userId = rel.user_id;
    
    // Use the username from the relationship data (already enriched by server)
    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const presenceStatus = rel.presence?.status || 'offline';
    const statusText = formatStatusText(presenceStatus, rel.presence?.custom_status);
    const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(displayName) : displayName.charAt(0).toUpperCase();
    
    // Check if this is the current user (self-friend indicator)
    const isSelf = String(rel.user_id) === String(AppState.currentUser?.id);
    const selfIndicator = isSelf ? '<span class="self-indicator">(You)</span>' : '';
    const presenceIndicator = `<span class="presence-dot ${presenceStatus}"></span>`;
    
    item.innerHTML = `
        <div class="friend-avatar" style="background: ${getAvatarColor(rel.user_id)}">
            <span class="avatar-initials">${initials}</span>
            ${presenceIndicator}
        </div>
        <div class="friend-info">
            <span class="friend-name">${escapeHtml(displayName)}${selfIndicator}</span>
            <span class="friend-status">${escapeHtml(statusText)}</span>
        </div>
        <div class="friend-buttons">
            ${isSelf ? '<button class="icon-btn dm-btn" title="Personal Notes"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>' : '<button class="icon-btn dm-btn" title="Message"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z"/></svg></button>'}
        </div>
    `;
    
    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);
    
    item.addEventListener('click', () => {
        if (isSelf) {
            openPersonalNotes();
        } else {
            openDM(rel.user_id);
        }
    });
    
    item.querySelector('.dm-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (isSelf) {
            openPersonalNotes();
        } else {
            openDM(rel.user_id);
        }
    });
    
    item.addEventListener('contextmenu', (e) => showFriendContextMenu(e, rel));
    
    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }
    
    return item;
}

/**
 * Create a self-item for the friends list (for personal notes)
 */
function createSelfItem() {
    const item = document.createElement('div');
    item.className = 'friend-item self-item';
    item.dataset.userId = AppState.currentUser?.id;
    
    const displayName = AppState.currentUser?.username || 'You';
    const presenceStatus = 'online'; // Self is always online when viewing
    const presenceIndicator = `<span class="presence-dot ${presenceStatus}"></span>`;
    const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(displayName) : displayName.charAt(0).toUpperCase();
    
    item.innerHTML = `
        <div class="friend-avatar" style="background: ${getAvatarColor(AppState.currentUser?.id || 0)}">
            <span class="avatar-initials">${initials}</span>
            ${presenceIndicator}
        </div>
        <div class="friend-info">
            <span class="friend-name">${escapeHtml(displayName)} <span class="self-indicator">(You)</span></span>
            <span class="friend-status">Personal Notes</span>
        </div>
        <div class="friend-buttons">
            <button class="icon-btn dm-btn" title="Personal Notes"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
        </div>
    `;
    
    // Try to load avatar by user ID
    if (AppState.currentUser?.id) {
        const avatarEl = item.querySelector('.friend-avatar');
        loadAvatarByUserId(avatarEl, AppState.currentUser.id);
    }
    
    item.addEventListener('click', () => openPersonalNotes());
    item.querySelector('.dm-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openPersonalNotes();
    });
    
    return item;
}

async function openPersonalNotes() {
    AppState.currentServer = null;
    
    // Cloud sync for notes is enabled on the backend.
    const cloudSyncEnabled = true; 
    
    if (cloudSyncEnabled) {
        // Try to get notes channel from server
        try {
            const result = await PlexiAPI.request('GET', '/users/@me/notes');
            if (result && result.id && !result.error) {
                // Use selectChannel for consistent UI and state
                await selectChannel(result.id);
                return;
            }
        } catch (e) {
            console.warn('Failed to get notes channel from server, falling back to local:', e);
        }
    }
    
    // Fallback to local storage if server doesn't support notes
    const localNotesId = 'personal-notes';
    AppState.currentChannel = {
        id: localNotesId,
        channel_type: 'notes',
        name: 'Personal Notes'
    };
    
    document.getElementById('content-title').textContent = 'Personal Notes';
    document.getElementById('welcome-screen')?.classList.add('hidden');
    document.getElementById('messages-list')?.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.remove('hidden');
    document.getElementById('members-sidebar')?.classList.add('hidden');
    
    // Track as last channel for restoration
    localStorage.setItem('plexichat-last-channel-id', localNotesId);
    
    await loadPersonalNotes();
}

async function loadPersonalNotes() {
    const list = document.getElementById('messages-list');
    if (!list) return;
    
    // Try to load from cloud first (will merge with local)
    await loadPersonalNotesFromCloud();
    
    // Get notes (now potentially merged from cloud)
    const notes = getPersonalNotes();
    
    if (notes.length === 0) {
        list.innerHTML = '<div class="no-messages">No personal notes yet. Start writing!</div>';
        return;
    }
    
    list.innerHTML = notes.map(note => createNoteHTML(note)).join('');
    
    list.querySelectorAll('.message').forEach(el => {
        const noteId = el.dataset.messageId;
        const note = notes.find(n => n.id === noteId);
        if (note) setupNoteEventHandlers(el, note);
    });
    
    list.scrollTop = list.scrollHeight;
}

// Personal notes cache
let _personalNotesCache = null;
let _personalNotesLoaded = false;

/**
 * Get personal notes - loads from cloud first, falls back to local
 */
function getPersonalNotes() {
    if (_personalNotesCache !== null) {
        return _personalNotesCache;
    }
    try {
        const stored = localStorage.getItem('plexichat_personal_notes');
        _personalNotesCache = stored ? JSON.parse(stored) : [];
        return _personalNotesCache;
    } catch {
        _personalNotesCache = [];
        return [];
    }
}

/**
 * Save personal notes - saves to localStorage only
 * NOTE: Cloud sync disabled until proper notes channel is implemented on server
 */
function savePersonalNotes(notes) {
    _personalNotesCache = notes;
    try {
        localStorage.setItem('plexichat_personal_notes', JSON.stringify(notes));
    } catch (e) {
        console.error('Failed to save notes locally:', e);
    }
    if (typeof syncSettingToCloud === 'function') {
        syncSettingToCloud('personal_notes', JSON.stringify(notes));
    } else if (typeof PlexiAPI !== 'undefined' && PlexiAPI?.setSetting) {
        PlexiAPI.setSetting('personal_notes', JSON.stringify(notes)).catch(err => {
            console.warn('Failed to sync personal notes to cloud:', err);
        });
    }
}

/**
 * Load personal notes from cloud (called on app init)
 * NOTE: Cloud sync disabled - server doesn't support individual settings endpoint
 * Personal notes are stored locally only until proper notes channel is implemented
 */
async function loadPersonalNotesFromCloud() {
    if (_personalNotesLoaded) return;
    _personalNotesLoaded = true;
    
    if (typeof PlexiAPI === 'undefined' || !PlexiAPI.getSetting) return;
    try {
        const result = await PlexiAPI.getSetting('personal_notes');
        if (!result || result.error || !result.value) return;
        let cloudNotes = [];
        try {
            cloudNotes = JSON.parse(result.value);
        } catch {
            return;
        }
        if (!Array.isArray(cloudNotes)) return;
        const localNotes = getPersonalNotes();
        const byId = new Map();
        localNotes.forEach(note => {
            if (note && note.id) byId.set(note.id, note);
        });
        cloudNotes.forEach(note => {
            if (!note || !note.id) return;
            const existing = byId.get(note.id);
            const existingTime = existing?.edited_at || existing?.created_at || 0;
            const incomingTime = note.edited_at || note.created_at || 0;
            if (!existing || incomingTime > existingTime) {
                byId.set(note.id, note);
            }
        });
        const merged = Array.from(byId.values()).sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
        if (merged.length > 0) savePersonalNotes(merged);
    } catch (e) {
        console.warn('Failed to load personal notes from cloud:', e);
    }
}

function createNoteHTML(note) {
    const edited = note.edited_at ? '<span class="message-edited">(edited)</span>' : '';
    
    return `
        <div class="message" data-message-id="${note.id}">
            <div class="message-avatar" style="background: ${getAvatarColor(AppState.currentUser?.id || 0)}">
                <span class="presence-dot online"></span>
            </div>
            <div class="message-content">
                <div class="message-header">
                    <span class="message-author">${escapeHtml(AppState.currentUser?.username || 'You')}</span>
                    <span class="message-timestamp">${formatTimestamp(note.created_at)}</span>
                </div>
                <div class="message-text">${escapeHtml(note.content || '')}${edited}</div>
            </div>
            <div class="message-actions">
                <button class="icon-btn edit-btn" title="Edit"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                <button class="icon-btn delete-btn" title="Delete"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
            </div>
        </div>
    `;
}

function setupNoteEventHandlers(element, note) {
    const editBtn = element.querySelector('.edit-btn');
    const deleteBtn = element.querySelector('.delete-btn');
    
    editBtn?.addEventListener('click', () => startEditNote(note));
    deleteBtn?.addEventListener('click', () => deleteNote(note.id));
}

function startEditNote(note) {
    AppState.editingMessage = { ...note, isNote: true };
    const input = document.getElementById('message-input');
    if (input) {
        input.value = note.content || '';
        input.focus();
        input.dataset.editId = note.id;
    }
}

function deleteNote(noteId) {
    if (!confirm('Delete this note?')) return;
    
    const notes = getPersonalNotes().filter(n => n.id !== noteId);
    savePersonalNotes(notes);
    
    document.querySelector(`[data-message-id="${noteId}"]`)?.remove();
    
    if (notes.length === 0) {
        const list = document.getElementById('messages-list');
        if (list) list.innerHTML = '<div class="no-messages">No personal notes yet. Start writing!</div>';
    }
    
    showToast('Note deleted', 'success');
}

async function sendPersonalNote(content) {
    if (!content.trim()) return;
    
    // If we have a server-side notes channel, use the regular message API
    if (AppState.currentChannel?.id && AppState.currentChannel.id !== 'personal-notes') {
        const editId = document.getElementById('message-input')?.dataset.editId;
        
        if (editId && AppState.editingMessage) {
            // Edit existing message via API
            const result = await PlexiAPI.editMessage(AppState.currentChannel.id, editId, content);
            if (result.error) {
                showToast('Failed to update note: ' + result.error.message, 'error');
                return;
            }
            AppState.editingMessage = null;
            delete document.getElementById('message-input').dataset.editId;
            showToast('Note updated', 'success');
        } else {
            // Send new message via API
            const result = await PlexiAPI.sendMessage(AppState.currentChannel.id, content);
            if (result.error) {
                showToast('Failed to save note: ' + result.error.message, 'error');
                return;
            }
            // Message will be added via handleNewMessage
            showToast('Note saved', 'success');
        }
        return;
    }
    
    // Fallback to local storage
    const notes = getPersonalNotes();
    const editId = document.getElementById('message-input')?.dataset.editId;
    
    if (editId && AppState.editingMessage?.isNote) {
        // Edit existing note
        const noteIndex = notes.findIndex(n => n.id === editId);
        if (noteIndex !== -1) {
            notes[noteIndex].content = content;
            notes[noteIndex].edited_at = Date.now();
            savePersonalNotes(notes);
            
            const el = document.querySelector(`[data-message-id="${editId}"]`);
            if (el) {
                const newEl = document.createElement('div');
                newEl.innerHTML = createNoteHTML(notes[noteIndex]);
                const noteDiv = newEl.firstElementChild;
                setupNoteEventHandlers(noteDiv, notes[noteIndex]);
                el.replaceWith(noteDiv);
            }
            
            showToast('Note updated', 'success');
        }
        
        AppState.editingMessage = null;
        delete document.getElementById('message-input').dataset.editId;
    } else {
        // Create new note
        const note = {
            id: 'note-' + Date.now() + '-' + Math.random().toString(36).substring(2, 11),
            content: content,
            created_at: Date.now(),
            edited_at: null
        };
        
        notes.push(note);
        savePersonalNotes(notes);
        
        const list = document.getElementById('messages-list');
        if (list) {
            const noMessages = list.querySelector('.no-messages');
            if (noMessages) noMessages.remove();
            
            const noteEl = document.createElement('div');
            noteEl.innerHTML = createNoteHTML(note);
            const noteDiv = noteEl.firstElementChild;
            setupNoteEventHandlers(noteDiv, note);
            list.appendChild(noteDiv);
            list.scrollTop = list.scrollHeight;
        }
        
        showToast('Note saved', 'success');
    }
}

function createBlockedItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.dataset.userId = rel.user_id;
    
    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    
    item.innerHTML = `
        <div class="friend-avatar" style="background: ${getAvatarColor(rel.user_id)}"></div>
        <div class="friend-info">
            <span class="friend-name">${escapeHtml(displayName)}</span>
            <span class="friend-status">Blocked</span>
        </div>
        <div class="friend-buttons">
            <button class="icon-btn unblock-btn" title="Unblock">🔓</button>
        </div>
    `;
    
    // Set avatar if available
    if (rel.avatar_url) {
        const avatarEl = item.querySelector('.friend-avatar');
        try {
            const resolved = new URL(rel.avatar_url, window.location.origin);
            if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
                avatarEl.style.backgroundImage = `url("${resolved.href.replace(/"/g, '%22')}")`;
                avatarEl.style.backgroundSize = 'cover';
            }
        } catch (_) {}
    }
    
    item.querySelector('.unblock-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        unblockUser(rel.user_id);
    });
    
    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }
    
    return item;
}

async function loadUserInfo(userId, element) {
    let user = await getCachedUser(userId);
    
    if (!user) {
        const result = await PlexiAPI.getUser(userId);
        if (!result.error) {
            user = result;
            await cacheUser(user);
        }
    }
    
    if (user) {
        const nameEl = element.querySelector('.friend-name');
        const avatarEl = element.querySelector('.friend-avatar');
        
        if (nameEl) nameEl.textContent = user.username;
        if (avatarEl) renderAvatar(avatarEl, user);
    }
}

function showFriendContextMenu(e, rel) {
    e.preventDefault();
    
    const items = [
        { label: 'Message', action: 'dm', handler: () => openDM(rel.user_id) },
        { label: 'View Profile', action: 'profile', handler: () => showUserProfile(rel.user_id) },
        { separator: true },
        { label: 'Remove Friend', action: 'remove', danger: true, handler: () => removeFriend(rel.user_id) },
        { label: 'Block', action: 'block', danger: true, handler: () => blockUser(rel.user_id) },
        { separator: true },
        { label: 'Report User', action: 'report', danger: true, handler: () => showReportUserModal(rel.user_id, rel.username) }
    ];
    
    ContextMenu.show(e.clientX, e.clientY, items);
}

/**
 * Show the report user modal
 */
function showReportUserModal(userId, username = null) {
    let modal = document.getElementById("report-user-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "report-user-modal";
        modal.className = "modal";
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Report User</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="modal-body">
                    <p style="color: var(--text-muted); margin-bottom: 16px;">
                        Report this user for behavior that violates community guidelines.
                        Reports are reviewed by moderators.
                    </p>
                    <div class="report-user-info" style="margin-bottom: 16px; padding: 12px; background: var(--bg-tertiary); border-radius: 8px; display: flex; align-items: center; gap: 12px;">
                        <div class="report-user-avatar" style="width: 48px; height: 48px; border-radius: 50%; background: var(--accent);"></div>
                        <div class="report-user-name" style="font-weight: 600;"></div>
                    </div>
                    <div class="form-group">
                        <label for="report-user-category">Category</label>
                        <select id="report-user-category" class="form-input">
                            <option value="harassment">Harassment</option>
                            <option value="hate_speech">Hate Speech</option>
                            <option value="threats">Threats</option>
                            <option value="spam">Spam</option>
                            <option value="impersonation">Impersonation</option>
                            <option value="inappropriate">Inappropriate Behavior</option>
                            <option value="other">Other</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="report-user-reason">Reason</label>
                        <input type="text" id="report-user-reason" class="form-input" placeholder="Brief reason for report" maxlength="500">
                    </div>
                    <div class="form-group">
                        <label for="report-user-details">Additional Details (optional)</label>
                        <textarea id="report-user-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close>Cancel</button>
                    <button class="btn btn-danger" id="submit-user-report-btn">Submit Report</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
        modal.querySelectorAll("[data-close]").forEach((btn) => {
            btn.addEventListener("click", () => modal.classList.add("hidden"));
        });
    }

    // Populate user info
    const nameEl = modal.querySelector(".report-user-name");
    const avatarEl = modal.querySelector(".report-user-avatar");
    nameEl.textContent = username || `User ${String(userId).slice(-4)}`;
    avatarEl.style.background = getAvatarColor(userId);
    
    // Try to load avatar
    if (typeof loadAvatarByUserId === 'function') {
        loadAvatarByUserId(avatarEl, userId);
    }

    // Store user data
    modal.dataset.userId = userId;

    // Reset form
    document.getElementById("report-user-category").value = "harassment";
    document.getElementById("report-user-reason").value = "";
    document.getElementById("report-user-details").value = "";

    // Setup submit handler
    const submitBtn = document.getElementById("submit-user-report-btn");
    submitBtn.onclick = () => submitUserReport(modal);

    modal.classList.remove("hidden");
}

/**
 * Submit a user report
 */
async function submitUserReport(modal) {
    const userId = modal.dataset.userId;
    const category = document.getElementById("report-user-category").value;
    const reason = document.getElementById("report-user-reason").value.trim();
    const details = document.getElementById("report-user-details").value.trim();

    if (!reason) {
        showToast("Please provide a reason for the report", "error");
        return;
    }

    const submitBtn = document.getElementById("submit-user-report-btn");
    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting...";

    try {
        const result = await PlexiAPI.reportUser(
            userId,
            reason,
            category,
            details || null,
            null // evidence_message_ids
        );

        if (result.error) {
            showToast("Failed to submit report: " + result.error.message, "error");
        } else {
            showToast("Report submitted successfully. Thank you for helping keep the community safe.", "success");
            modal.classList.add("hidden");
        }
    } catch (error) {
        showToast("Failed to submit report", "error");
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit Report";
    }
}

async function sendFriendRequest(identifier, message = null) {
    let userId = identifier;
    
    // Support both user ID and username lookup
    if (!/^\d+$/.test(identifier)) {
        // Try to find user by username
        const searchResult = await PlexiAPI.searchUserByUsername(identifier);
        if (searchResult.error || !searchResult.id) {
            showToast('User not found. Try using their user ID instead.', 'error');
            return;
        }
        userId = searchResult.id;
    }
    
    const result = await PlexiAPI.sendFriendRequest(userId, message);
    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 400) errorMsg = 'Cannot send friend request to yourself';
        else if (result.error.code === 403) errorMsg = 'This user has blocked you';
        else if (result.error.code === 404) errorMsg = 'User not found';
        else if (result.error.code === 409) errorMsg = 'Friend request already sent or already friends';
        
        showToast(errorMsg, 'error');
        return;
    }
    
    showToast('Friend request sent!', 'success');
    await loadFriendsList();
}

async function acceptFriendRequest(userId) {
    const result = await PlexiAPI.acceptFriendRequest(userId);
    if (result.error) {
        showToast('Failed to accept friend request: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Friend request accepted!', 'success');
    await loadFriendsList();
}

async function declineFriendRequest(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        showToast('Failed to decline friend request: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Friend request declined', 'success');
    await loadFriendsList();
}

async function cancelFriendRequest(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        showToast('Failed to cancel friend request: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Friend request cancelled', 'success');
    await loadFriendsList();
}

async function removeFriend(userId) {
    if (!confirm('Are you sure you want to remove this friend?')) return;
    
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        showToast('Failed to remove friend: ' + result.error.message, 'error');
        return;
    }
    
    showToast('Friend removed', 'success');
    await loadFriendsList();
}

async function blockUser(userId) {
    if (!confirm('Are you sure you want to block this user?')) return;
    
    const result = await PlexiAPI.blockUser(userId);
    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 400) errorMsg = 'Cannot block yourself';
        else if (result.error.code === 404) errorMsg = 'User not found';
        else if (result.error.code === 409) errorMsg = 'User already blocked';
        
        showToast(errorMsg, 'error');
        return;
    }
    
    showToast('User blocked', 'success');
    await loadFriendsList();
}

async function unblockUser(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        showToast('Failed to unblock user: ' + result.error.message, 'error');
        return;
    }
    
    showToast('User unblocked', 'success');
    await loadFriendsList();
}

async function openDM(userId) {
    // Open personal notes for self
    if (userId === AppState.currentUser?.id || userId === String(AppState.currentUser?.id)) {
        await openPersonalNotes();
        return;
    }
    
    const result = await PlexiAPI.createDM(userId);
    if (result.error) {
        showToast('Failed to open DM: ' + result.error.message, 'error');
        return;
    }
    
    if (result.id) {
        // Use selectChannel for consistent UI and state
        await selectChannel(result.id);
    }
}

async function showUserProfile(userId) {
    const modal = document.getElementById('user-profile-modal');
    if (!modal) return;
    
    // Show modal with loading state
    openModal('user-profile-modal');
    
    const usernameEl = document.getElementById('profile-username');
    const userIdEl = document.getElementById('profile-user-id');
    const avatarEl = document.getElementById('profile-avatar');
    const presenceDotEl = document.getElementById('profile-presence-dot');
    const statusEl = document.getElementById('profile-status');
    const createdAtEl = document.getElementById('profile-created-at');
    const actionsEl = document.getElementById('profile-actions');
    
    // Reset to loading state
    if (usernameEl) usernameEl.textContent = 'Loading...';
    if (userIdEl) userIdEl.textContent = '';
    if (statusEl) statusEl.textContent = '';
    if (createdAtEl) createdAtEl.textContent = '';
    if (actionsEl) actionsEl.innerHTML = '';
    if (avatarEl) {
        avatarEl.style.backgroundImage = '';
        avatarEl.style.background = '#5865f2';
    }
    if (presenceDotEl) presenceDotEl.className = 'profile-presence-dot offline';
    
    try {
        // Fetch user info
        const user = await PlexiAPI.getUser(userId);
        if (user.error) {
            showToast('Failed to load user profile', 'error');
            closeModal('user-profile-modal');
            return;
        }
        
        // Fetch presence info
        const presence = await PlexiAPI.getPresence(userId);
        
        // Update UI with user data
        if (usernameEl) usernameEl.textContent = user.username || 'Unknown User';
        if (userIdEl) userIdEl.textContent = `ID: ${user.id}`;
        
        // Set avatar with initials fallback
        if (avatarEl) {
            renderAvatar(avatarEl, user, true);
        }
        
        // Set presence
        const status = presence?.status || 'offline';
        if (presenceDotEl) presenceDotEl.className = `profile-presence-dot ${status}`;
        if (statusEl) {
            const statusText = formatStatusText(status, presence?.custom_status);
            statusEl.textContent = statusText;
            statusEl.className = `profile-status ${status}`;
        }
        
        // Set created at date
        if (createdAtEl && user.created_at) {
            const date = new Date(user.created_at);
            createdAtEl.textContent = date.toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });
        }
        
        // Set up action buttons
        if (actionsEl) {
            const isSelf = String(userId) === String(AppState.currentUser?.id);
            const relationship = AppState.relationships.find(r => String(r.user_id) === String(userId));
            
            if (isSelf) {
                actionsEl.innerHTML = '<span class="profile-self-label">This is you!</span>';
            } else if (relationship?.status === 'friend') {
                actionsEl.innerHTML = `
                    <button class="btn btn-primary" id="profile-dm-btn">Send Message</button>
                    <button class="btn btn-danger" id="profile-remove-btn">Remove Friend</button>
                    <button class="btn btn-secondary btn-sm" id="profile-report-btn" style="margin-top: 8px;">Report User</button>
                `;
                document.getElementById('profile-dm-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    openDM(userId);
                });
                document.getElementById('profile-remove-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    removeFriend(userId);
                });
                document.getElementById('profile-report-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    showReportUserModal(userId, user.username);
                });
            } else if (relationship?.status === 'pending_incoming') {
                actionsEl.innerHTML = `
                    <button class="btn btn-primary" id="profile-accept-btn">Accept Request</button>
                    <button class="btn btn-secondary" id="profile-decline-btn">Decline</button>
                `;
                document.getElementById('profile-accept-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    acceptFriendRequest(userId);
                });
                document.getElementById('profile-decline-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    declineFriendRequest(userId);
                });
            } else if (relationship?.status === 'pending_outgoing') {
                actionsEl.innerHTML = `
                    <button class="btn btn-secondary" id="profile-cancel-btn">Cancel Request</button>
                `;
                document.getElementById('profile-cancel-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    cancelFriendRequest(userId);
                });
            } else if (relationship?.status === 'blocked') {
                actionsEl.innerHTML = `
                    <button class="btn btn-secondary" id="profile-unblock-btn">Unblock</button>
                `;
                document.getElementById('profile-unblock-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    unblockUser(userId);
                });
            } else {
                actionsEl.innerHTML = `
                    <button class="btn btn-primary" id="profile-add-btn">Add Friend</button>
                    <button class="btn btn-danger" id="profile-block-btn">Block</button>
                    <button class="btn btn-secondary btn-sm" id="profile-report-btn" style="margin-top: 8px;">Report User</button>
                `;
                document.getElementById('profile-add-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    sendFriendRequest(userId);
                });
                document.getElementById('profile-block-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    blockUser(userId);
                });
                document.getElementById('profile-report-btn')?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    showReportUserModal(userId, user.username);
                });
            }
        }
    } catch (err) {
        console.error('Error loading user profile:', err);
        showToast('Failed to load user profile', 'error');
        closeModal('user-profile-modal');
    }
}

function handleRelationshipAdd(data) {
    // Handle both string and number user_id comparisons
    const userId = String(data.user_id);
    const existingIndex = AppState.relationships.findIndex(r => String(r.user_id) === userId);
    
    if (existingIndex !== -1) {
        // Update existing relationship
        AppState.relationships[existingIndex] = { ...AppState.relationships[existingIndex], ...data };
    } else {
        // Add new relationship
        AppState.relationships.push(data);
    }
    
    // Always cache updated relationships
    cacheRelationships(AppState.relationships);
    
    // Always re-render the friends list if it's currently being displayed
    // or to ensure it's ready when the user switches to it
    renderFriendsList();
    
    // Show appropriate toast messages
    if (data.status === 'pending_incoming') {
        showToast(`New friend request from ${data.username || 'a user'}!`, 'info');
    } else if (data.status === 'friend') {
        showToast(`You are now friends with ${data.username || 'a user'}!`, 'success');
    } else if (data.status === 'pending_outgoing') {
        showToast(`Friend request sent to ${data.username || 'a user'}.`, 'success');
    }
}

function handleRelationshipRemove(data) {
    // Handle both string and number user_id comparisons
    const userId = String(data.user_id);
    AppState.relationships = AppState.relationships.filter(r => String(r.user_id) !== userId);
    
    // Cache updated relationships
    cacheRelationships(AppState.relationships);
    
    renderFriendsList();
}

function handlePresenceUpdate(data) {
    // Handle both string and number user_id comparisons
    const userId = String(data.user_id);
    const presenceData = {
        status: data.status,
        custom_status: data.custom_status,
        custom_emoji: data.custom_emoji
    };
    
    // Update in relationships array
    const rel = AppState.relationships.find(r => String(r.user_id) === userId);
    if (rel) {
        rel.presence = presenceData;
    }
    
    // Update current user status display if it's our own presence
    if (userId === String(AppState.currentUser?.id)) {
        const statusDisplay = document.getElementById('status-display');
        if (statusDisplay) {
            statusDisplay.textContent = formatStatusText(data.status, data.custom_status);
        }
        // Update user panel presence dot
        const userPanelDot = document.querySelector('#user-panel .presence-dot');
        if (userPanelDot) {
            userPanelDot.className = `presence-dot ${data.status}`;
        }
        // Update user presence dot in header
        const userPresenceDot = document.getElementById('user-presence-dot');
        if (userPresenceDot) {
            userPresenceDot.className = `presence-dot ${data.status}`;
        }
    }
    
    // Update friend item in the friends list (always update, even when viewing server)
    const friendItem = document.querySelector(`.friend-item[data-user-id="${data.user_id}"]`);
    if (friendItem) {
        const statusEl = friendItem.querySelector('.friend-status');
        if (statusEl && !statusEl.textContent.includes('request')) {
            statusEl.textContent = formatStatusText(data.status, data.custom_status);
        }
        const presenceDot = friendItem.querySelector('.presence-dot');
        if (presenceDot) {
            presenceDot.className = `presence-dot ${data.status}`;
        }
    }
    
    // Update member list in all cached servers
    for (const serverId in AppState.members) {
        const members = AppState.members[serverId];
        if (members) {
            const member = members.find(m => String(m.user_id || m.id) === userId);
            if (member) {
                const oldStatus = member.presence?.status;
                member.presence = presenceData;
                
                // Check if status category changed
                const wasOnline = oldStatus === 'online' || oldStatus === 'idle' || oldStatus === 'dnd';
                const isOnline = data.status === 'online' || data.status === 'idle' || data.status === 'dnd';
                
                if (AppState.currentServer?.id === serverId) {
                    if (wasOnline !== isOnline) {
                        // Status category changed, need to re-render to move between sections
                        renderMembersList(serverId);
                    } else {
                        // Just update the presence dot in place
                        updateMemberPresenceInPlace(userId, data.status);
                    }
                }
            } else if (String(serverId) === String(AppState.currentServer?.id)) {
                // Member not in cache but we're viewing this server - reload members
                // This can happen if presence update arrives before members are loaded
                if (typeof loadMembers === 'function') {
                    loadMembers(serverId);
                }
            }
        }
    }
}

/**
 * Update member presence dot in place without re-rendering the entire list
 */
function updateMemberPresenceInPlace(userId, status) {
    const memberItem = document.querySelector(`.member-item[data-user-id="${userId}"]`);
    if (memberItem) {
        const presenceDot = memberItem.querySelector('.presence-dot');
        if (presenceDot) {
            presenceDot.className = `presence-dot ${status}`;
        }
    }
}

function formatStatusText(status, customStatus = null) {
    if (customStatus) return customStatus;
    switch (status) {
        case 'online': return 'Online';
        case 'idle': return 'Away';
        case 'dnd': return 'Busy';
        case 'invisible': return 'Invisible';
        default: return 'Offline';
    }
}

/**
 * Update friend presence indicator in the UI
 * Called from websocket when PRESENCE_UPDATE is received
 * Note: This is a lightweight update for just the status dot
 */
function updateFriendPresence(userId, status) {
    const userIdStr = String(userId);
    
    // Update in relationships array
    const rel = AppState.relationships.find(r => String(r.user_id) === userIdStr);
    if (rel) {
        if (!rel.presence) rel.presence = {};
        rel.presence.status = status;
    }
    
    // Update friend item presence dot
    const friendItem = document.querySelector(`.friend-item[data-user-id="${userId}"]`);
    if (friendItem) {
        const presenceDot = friendItem.querySelector('.presence-dot');
        if (presenceDot) {
            presenceDot.className = `presence-dot ${status}`;
        }
    }
    
    // Update member item presence dot
    const memberItem = document.querySelector(`.member-item[data-user-id="${userId}"]`);
    if (memberItem) {
        const presenceDot = memberItem.querySelector('.presence-dot');
        if (presenceDot) {
            presenceDot.className = `presence-dot ${status}`;
        }
    }
}

/**
 * Plexichat State Management & IndexedDB Cache
 */
var AppState = window.AppState || {
    currentUser: null,
    currentServer: null,
    currentChannel: null,
    servers: [],
    channels: {},
    messages: {},
    members: {},
    roles: {},
    relationships: [],
    replyingTo: null,
    editingMessage: null,
    ws: null,
    wsReconnectAttempts: 0,
    wsHeartbeatInterval: null,
    typingUsers: {},
    db: null,
    currentInviteCode: null,
    currentInviteServerId: null,
    unreadCounts: {},
    currentUserStatus: "online",
    messagingSettings: {
        read_receipts_enabled: true,
        typing_indicators_enabled: true,
        compact_messages_enabled: true
    }
};

const DB_NAME = 'PlexichatCache';
const DB_VERSION = 2;
const DB_OPEN_TIMEOUT_MS = 1500;

async function initDB() {
    return new Promise((resolve) => {
        let request;
        let settled = false;
        const settle = (result = null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            resolve(result);
        };

        const timeoutId = window.setTimeout(() => {
            console.warn('IndexedDB open timed out; continuing without cache.');
            settle(null);
        }, DB_OPEN_TIMEOUT_MS);

        try {
            request = indexedDB.open(DB_NAME, DB_VERSION);
        } catch (error) {
            console.warn('IndexedDB open threw synchronously; continuing without cache.', error);
            settle(null);
            return;
        }

        request.onerror = () => {
            console.warn('IndexedDB unavailable; continuing without cache.', request.error);
            settle(null);
        };

        request.onblocked = () => {
            console.warn('IndexedDB open blocked by another tab; continuing without cache.');
            settle(null);
        };

        request.onsuccess = () => {
            const db = request.result;
            AppState.db = db;
            db.onversionchange = () => {
                console.warn('IndexedDB version changed; closing stale cache connection.');
                try {
                    db.close();
                } catch (error) {
                    console.warn('Failed to close stale IndexedDB connection cleanly.', error);
                }
                if (AppState.db === db) {
                    AppState.db = null;
                }
            };
            settle(db);
        };

        request.onupgradeneeded = (event) => {
            const db = event.target.result;

            if (!db.objectStoreNames.contains('messages')) {
                const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
                msgStore.createIndex('channel_id', 'channel_id', { unique: false });
                msgStore.createIndex('created_at', 'created_at', { unique: false });
            }

            if (!db.objectStoreNames.contains('servers')) {
                db.createObjectStore('servers', { keyPath: 'id' });
            }

            if (!db.objectStoreNames.contains('channels')) {
                const chStore = db.createObjectStore('channels', { keyPath: 'id' });
                chStore.createIndex('server_id', 'server_id', { unique: false });
            }

            if (!db.objectStoreNames.contains('users')) {
                db.createObjectStore('users', { keyPath: 'id' });
            }
        };
    });
}

async function cacheMessages(channelId, messages) {
    if (!AppState.db || !channelId) return;

    // If we are caching a batch of messages (like from loadMessages), 
    // we should ideally clear the existing ones first to ensure deletions are reflected.
    // However, if it's just one or two (incremental), we just put() them.
    // We'll let the caller decide by calling clearChannelMessages themselves for now,
    // as seen in MessageState.loadMessages.

    const preparedMessages = [];
    // Encrypt all messages BEFORE starting the transaction
    for (const msg of messages) {
        const encryptedMsg = { ...msg, channel_id: channelId };
        if (window.PlexiCrypto && PlexiCrypto.isReady()) {
            try {
                // Store encrypted content separately but KEEP original content
                // This ensures messages display correctly even if crypto fails later
                encryptedMsg._encrypted_content = await PlexiCrypto.encrypt(msg.content);
            } catch (e) {
                console.warn('Failed to encrypt message for cache:', e);
            }
        }
        preparedMessages.push(encryptedMsg);
    }

    // Now store all prepared messages in a single transaction
    const tx = AppState.db.transaction('messages', 'readwrite');
    const store = tx.objectStore('messages');
    for (const encryptedMsg of preparedMessages) {
        store.put(encryptedMsg);
    }
}

async function getCachedMessages(channelId, limit = 50) {
    if (!AppState.db) return [];
    return new Promise(async (resolve) => {
        const tx = AppState.db.transaction('messages', 'readonly');
        const store = tx.objectStore('messages');
        const index = store.index('channel_id');
        const request = index.getAll(channelId);
        request.onsuccess = async () => {
            let messages = request.result || [];

            // Decrypt messages if encrypted
            // Initialize crypto if needed before decrypting
            if (window.PlexiCrypto && !PlexiCrypto.isReady() && AppState.currentUser && window.PLEXICHAT_API_READY) {
                try {
                    await PlexiCrypto.init(AppState.currentUser.id, window.PLEXICHAT_API_READY.token);
                } catch (e) {
                    console.warn('Failed to init crypto for cache decryption:', e);
                }
            }

            if (window.PlexiCrypto && PlexiCrypto.isReady() && messages.length > 0) {
                const decryptionPromises = messages.map(async (msg) => {
                    if (msg._encrypted_content) {
                        try {
                            const decrypted = await PlexiCrypto.decrypt(msg._encrypted_content);
                            // Only use decrypted content if it's valid
                            if (decrypted && decrypted !== '[encrypted]' && decrypted !== 'null') {
                                return { ...msg, content: decrypted };
                            }
                        } catch (e) {
                            // Decryption failed, but original content is still intact
                            console.warn('Failed to decrypt message cache, using original:', e);
                        }
                    }
                    return msg;
                });
                messages = await Promise.all(decryptionPromises);
            }

            messages.sort((a, b) => a.created_at - b.created_at);
            // Return more messages for search, but limit for display
            resolve(messages.slice(-limit));
        };
        request.onerror = () => resolve([]);
    });
}

/**
 * Get all cached messages for a channel (for search)
 */
async function getAllCachedMessages(channelId) {
    return getCachedMessages(channelId, 1000);
}

async function clearChannelMessages(channelId) {
    if (!AppState.db || !channelId) return;
    return new Promise((resolve) => {
        const tx = AppState.db.transaction('messages', 'readwrite');
        const store = tx.objectStore('messages');
        const index = store.index('channel_id');
        const request = index.openKeyCursor(IDBKeyRange.only(channelId));

        request.onsuccess = (event) => {
            const cursor = event.target.result;
            if (cursor) {
                store.delete(cursor.primaryKey);
                cursor.continue();
            } else {
                resolve(true);
            }
        };
        request.onerror = () => resolve(false);
    });
}

async function deleteCachedMessage(messageId) {
    if (!AppState.db || !messageId) return;
    const tx = AppState.db.transaction('messages', 'readwrite');
    const store = tx.objectStore('messages');
    // Ensure we handle both string and numeric IDs correctly
    store.delete(String(messageId));
}

async function cacheServers(servers) {
    if (!AppState.db) return;
    const tx = AppState.db.transaction('servers', 'readwrite');
    const store = tx.objectStore('servers');
    for (const server of servers) {
        store.put(server);
    }
}

async function getCachedServers() {
    if (!AppState.db) return [];
    return new Promise((resolve) => {
        const tx = AppState.db.transaction('servers', 'readonly');
        const store = tx.objectStore('servers');
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
    });
}

async function cacheChannels(serverId, channels) {
    if (!AppState.db) return;
    await clearCachedChannels(serverId);

    return new Promise((resolve) => {
        const tx = AppState.db.transaction('channels', 'readwrite');
        const store = tx.objectStore('channels');
        for (const channel of channels) {
            store.put({ ...channel, server_id: serverId });
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
    });
}

async function clearCachedChannels(serverId) {
    if (!AppState.db) return;

    return new Promise((resolve) => {
        const tx = AppState.db.transaction('channels', 'readwrite');
        const store = tx.objectStore('channels');
        const index = store.index('server_id');
        const request = index.openCursor(IDBKeyRange.only(serverId));

        request.onsuccess = (event) => {
            const cursor = event.target.result;
            if (cursor) {
                cursor.delete();
                cursor.continue();
            }
        };

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
    });
}

async function getCachedChannels(serverId) {
    if (!AppState.db) return [];
    return new Promise((resolve) => {
        const tx = AppState.db.transaction('channels', 'readonly');
        const store = tx.objectStore('channels');
        const index = store.index('server_id');
        const request = index.getAll(serverId);
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
    });
}

async function upsertCachedChannel(channel) {
    if (!AppState.db || !channel?.id) return;

    return new Promise((resolve) => {
        const tx = AppState.db.transaction('channels', 'readwrite');
        tx.objectStore('channels').put(channel);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
    });
}

async function deleteCachedChannel(channelId) {
    if (!AppState.db || !channelId) return;

    return new Promise((resolve) => {
        const tx = AppState.db.transaction('channels', 'readwrite');
        tx.objectStore('channels').delete(channelId);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
    });
}

async function cacheUser(user) {
    if (!AppState.db || !user) return;
    const tx = AppState.db.transaction('users', 'readwrite');
    const store = tx.objectStore('users');
    store.put(user);
}

async function getCachedUser(userId) {
    if (!AppState.db) return null;
    return new Promise((resolve) => {
        const tx = AppState.db.transaction('users', 'readonly');
        const store = tx.objectStore('users');
        const request = store.get(userId);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
    });
}

async function cacheRelationships(relationships) {
    if (!AppState.db) return;
    const tx = AppState.db.transaction('users', 'readwrite');
    const store = tx.objectStore('users');
    for (const rel of relationships) {
        // Store relationships as users with a special flag if needed, 
        // but for now just caching the user data part is useful
        store.put({ ...rel, id: rel.user_id, _is_relationship: true });
    }
    // Also store the full list in a special key
    localStorage.setItem('plexichat_relationships', JSON.stringify(relationships));
}

async function getCachedRelationships() {
    try {
        const stored = localStorage.getItem('plexichat_relationships');
        return stored ? JSON.parse(stored) : [];
    } catch (e) {
        return [];
    }
}

async function clearCachedUser(userId) {
    if (!AppState.db) return;
    return new Promise((resolve) => {
        const tx = AppState.db.transaction('users', 'readwrite');
        const store = tx.objectStore('users');
        const request = store.delete(userId);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
    });
}

async function clearCache() {
    console.log('[clearCache] Starting comprehensive cache clear...');

    // Close the database connection if open
    if (AppState.db) {
        try {
            AppState.db.close();
        } catch (e) {
            console.warn('Error closing database:', e);
        }
        AppState.db = null;
    }

    // Delete the entire IndexedDB database
    try {
        await new Promise((resolve, reject) => {
            const req = indexedDB.deleteDatabase(DB_NAME);
            req.onsuccess = () => {
                console.log('IndexedDB deleted successfully');
                resolve();
            };
            req.onerror = () => {
                console.warn('Failed to delete IndexedDB:', req.error);
                resolve(); // Continue anyway
            };
            req.onblocked = () => {
                console.warn('IndexedDB delete blocked');
                resolve();
            };
        });
    } catch (e) {
        console.warn('Failed to delete IndexedDB:', e);
    }

    // Clear URL preview cache from localStorage
    try {
        localStorage.removeItem(URL_PREVIEW_CACHE_KEY);
    } catch (e) {
        console.warn('Failed to clear URL preview cache:', e);
    }

    // Clear any other plexichat localStorage items
    try {
        const keysToRemove = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('plexichat') && key !== 'plexichat_server_address') {
                keysToRemove.push(key);
            }
        }
        keysToRemove.forEach(key => localStorage.removeItem(key));
    } catch (e) {
        console.warn('Failed to clear localStorage:', e);
    }

    console.log('[clearCache] All caches cleared');
}


// ==================== URL Preview Cache ====================

const URL_PREVIEW_CACHE_KEY = 'plexichat_url_previews';
const URL_PREVIEW_MAX_AGE = 86400000; // 24 hours

/**
 * Get cached URL preview
 * @param {string} url - URL to get preview for
 * @returns {Object|null} - Cached preview data or null
 */
function getCachedUrlPreview(url) {
    try {
        const cache = JSON.parse(localStorage.getItem(URL_PREVIEW_CACHE_KEY) || '{}');
        const entry = cache[url];
        if (entry && Date.now() - entry.timestamp < URL_PREVIEW_MAX_AGE) {
            return entry.data;
        }
        // Clean up expired entry
        if (entry) {
            delete cache[url];
            localStorage.setItem(URL_PREVIEW_CACHE_KEY, JSON.stringify(cache));
        }
    } catch (e) { }
    return null;
}

/**
 * Cache URL preview data
 * @param {string} url - URL to cache preview for
 * @param {Object} data - Preview data to cache
 */
function cacheUrlPreview(url, data) {
    try {
        const cache = JSON.parse(localStorage.getItem(URL_PREVIEW_CACHE_KEY) || '{}');

        // Limit cache size to 100 entries
        const keys = Object.keys(cache);
        if (keys.length >= 100) {
            // Remove oldest entries
            const sorted = keys.sort((a, b) => cache[a].timestamp - cache[b].timestamp);
            for (let i = 0; i < 20; i++) {
                delete cache[sorted[i]];
            }
        }

        cache[url] = {
            data: data,
            timestamp: Date.now()
        };
        localStorage.setItem(URL_PREVIEW_CACHE_KEY, JSON.stringify(cache));
    } catch (e) { }
}

/**
 * Clear URL preview cache
 */
function clearUrlPreviewCache() {
    try {
        localStorage.removeItem(URL_PREVIEW_CACHE_KEY);
    } catch (e) { }
}

/**
 * Handle authentication failure - clears all auth data and redirects to login
 * This should be called whenever a 401/403 error is received from the API
 * @param {string} reason - Optional reason for the logout (for logging)
 */
function handleAuthFailure(reason = 'Authentication failed') {
    console.warn('Auth failure:', reason);

    // Clear localStorage auth data
    localStorage.removeItem('plexichat-token');
    localStorage.removeItem('plexichat_token');
    localStorage.removeItem('plexichat_user');

    // Comprehensive cache clear (IndexedDB and localStorage)
    if (typeof clearCache === 'function') {
        clearCache().catch(err => console.warn('Failed to clear cache during auth failure:', err));
    } else {
        // Fallback if clearCache isn't available
        if (typeof clearCachedUser === 'function') {
            clearCachedUser('current').catch(() => { });
        }
    }

    // Small delay to ensure cleanups start and UI is responsive
    setTimeout(() => {
        // Redirect with force_logout to ensure Flask session is cleared
        // Use replace() to avoid back-button issues into a broken session
        console.log('Redirecting to login...');
        window.location.replace('/login?force_logout=1');

        // Final fallback after 2 seconds if replace() failed
        setTimeout(() => {
            window.location.href = '/login?force_logout=1';
        }, 2000);
    }, 300);
}

// Export functions to window for other modules
window.cacheMessages = cacheMessages;
window.getCachedMessages = getCachedMessages;
window.clearChannelMessages = clearChannelMessages;
window.deleteCachedMessage = deleteCachedMessage;
window.cacheServers = cacheServers;
window.getCachedServers = getCachedServers;
window.cacheChannels = cacheChannels;
window.clearCachedChannels = clearCachedChannels;
window.getCachedChannels = getCachedChannels;
window.upsertCachedChannel = upsertCachedChannel;
window.deleteCachedChannel = deleteCachedChannel;
window.clearCache = clearCache;
window.handleAuthFailure = handleAuthFailure;

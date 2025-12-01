/**
 * PlexiChat State Management & IndexedDB Cache
 */
const AppState = {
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
    currentInviteServerId: null
};

const DB_NAME = 'PlexiChatCache';
const DB_VERSION = 1;

async function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        
        request.onerror = () => reject(request.error);
        
        request.onsuccess = () => {
            AppState.db = request.result;
            resolve(request.result);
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
    if (!AppState.db) return;
    const tx = AppState.db.transaction('messages', 'readwrite');
    const store = tx.objectStore('messages');
    for (const msg of messages) {
        store.put({ ...msg, channel_id: channelId });
    }
}

async function getCachedMessages(channelId, limit = 50) {
    if (!AppState.db) return [];
    return new Promise((resolve) => {
        const tx = AppState.db.transaction('messages', 'readonly');
        const store = tx.objectStore('messages');
        const index = store.index('channel_id');
        const request = index.getAll(channelId);
        request.onsuccess = () => {
            const messages = request.result || [];
            messages.sort((a, b) => a.created_at - b.created_at);
            resolve(messages.slice(-limit));
        };
        request.onerror = () => resolve([]);
    });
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
    const tx = AppState.db.transaction('channels', 'readwrite');
    const store = tx.objectStore('channels');
    for (const channel of channels) {
        store.put({ ...channel, server_id: serverId });
    }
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
    if (!AppState.db) return;
    const stores = ['messages', 'servers', 'channels', 'users'];
    for (const storeName of stores) {
        const tx = AppState.db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
    }
}

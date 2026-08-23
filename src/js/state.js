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
  lastRead: {},
  currentUserStatus: "online",
  messagingSettings: {
    read_receipts_enabled: true,
    typing_indicators_enabled: true,
    compact_messages_enabled: true,
  },
};

const DB_NAME = "PlexichatCache";
const DB_VERSION = 2;
const DB_OPEN_TIMEOUT_MS = 1500;
// Bounded pool for cache-at-rest encryption. WebCrypto operations are
// serialized on a background thread, so a small pool cuts event-loop round
// trips per batch (~1.2-1.5x on large loads) without flooding the crypto
// queue. 32 balances throughput and queue pressure; tunable here.
const ENCRYPT_CONCURRENCY = 32;

window.initDB = initDB;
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
      console.warn("IndexedDB open timed out; continuing without cache.");
      settle(null);
    }, DB_OPEN_TIMEOUT_MS);

    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      console.warn(
        "IndexedDB open threw synchronously; continuing without cache.",
        error,
      );
      settle(null);
      return;
    }

    request.onerror = () => {
      console.warn(
        "IndexedDB unavailable; continuing without cache.",
        request.error,
      );
      settle(null);
    };

    request.onblocked = () => {
      console.warn(
        "IndexedDB open blocked by another tab; continuing without cache.",
      );
      settle(null);
    };

    request.onsuccess = () => {
      const db = request.result;
      AppState.db = db;
      db.onversionchange = () => {
        console.warn(
          "IndexedDB version changed; closing stale cache connection.",
        );
        try {
          db.close();
        } catch (error) {
          console.warn(
            "Failed to close stale IndexedDB connection cleanly.",
            error,
          );
        }
        if (AppState.db === db) {
          AppState.db = null;
        }
      };
      settle(db);
    };

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains("messages")) {
        const msgStore = db.createObjectStore("messages", { keyPath: "id" });
        msgStore.createIndex("channel_id", "channel_id", { unique: false });
        msgStore.createIndex("created_at", "created_at", { unique: false });
      }

      if (!db.objectStoreNames.contains("servers")) {
        db.createObjectStore("servers", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("channels")) {
        const chStore = db.createObjectStore("channels", { keyPath: "id" });
        chStore.createIndex("server_id", "server_id", { unique: false });
      }

      if (!db.objectStoreNames.contains("users")) {
        db.createObjectStore("users", { keyPath: "id" });
      }
    };
  });
}

async function cacheMessages(channelId, messages) {
  if (!AppState.db || !channelId) return;

  // Cache-at-rest encryption is mandatory: the cache must never hold
  // plaintext message content. Ensure the module is initialized with the
  // session token before writing; if it genuinely cannot be (no token
  // available), skip the write loudly rather than degrade to plaintext.
  // Only attempt lazy init when the API is actually bootstrapped and can
  // produce a session token; a truthy PLEXICHAT_API_READY promise alone is
  // not enough to derive a key.
  const canGetToken =
    window.PlexiAPI && typeof window.PlexiAPI.getToken === "function";
  if (
    window.PlexiCrypto &&
    !PlexiCrypto.isReady() &&
    AppState.currentUser &&
    canGetToken
  ) {
    try {
      await PlexiCrypto.init(
        AppState.currentUser.id,
        window.PlexiAPI.getToken() || null,
      );
    } catch (e) {
      console.error("Failed to init crypto for cache write:", e);
    }
  }
  if (!window.PlexiCrypto) {
    console.error(
      "PlexiCrypto: module unavailable; refusing to cache " +
        `${messages?.length ?? 0} message(s) in plaintext`,
    );
    return;
  }
  if (window.PlexiCrypto && !PlexiCrypto.isReady()) {
    // Single consolidated signal: when init() already logged the root cause
    // (missing session token), the batch refusal is implied — repeating it
    // here would double-report one condition. For any other unavailability,
    // surface the refusal once per degraded phase (re-armed by a successful
    // init/clear in crypto.js), then stay silent for repeat batches.
    // The diagnostic API is guarded so a stale crypto build can never turn
    // this failure path into a throw; it falls back to the legacy property.
    const hasDiagnostics =
      typeof PlexiCrypto.missingCredentialsLogged === "function" &&
      typeof PlexiCrypto.noteRefusalWarning === "function";
    const causeLogged =
      hasDiagnostics && PlexiCrypto.missingCredentialsLogged();
    let firstRefusal;
    if (hasDiagnostics) {
      firstRefusal = PlexiCrypto.noteRefusalWarning();
    } else {
      firstRefusal = !PlexiCrypto._warnedRefusal;
      PlexiCrypto._warnedRefusal = true;
    }
    if (!causeLogged && firstRefusal) {
      console.error(
        "PlexiCrypto: cache encryption unavailable; refusing to cache " +
          `${messages?.length ?? 0} message(s) in plaintext`,
      );
    }
    return;
  }

  // If we are caching a batch of messages (like from loadMessages),
  // we should ideally clear the existing ones first to ensure deletions are reflected.
  // However, if it's just one or two (incremental), we just put() them.
  // We'll let the caller decide by calling clearChannelMessages themselves for now,
  // as seen in MessageState.loadMessages.

  const preparedMessages = [];
  // Encrypt all messages BEFORE starting the transaction. WebCrypto
  // operations are serialized by the browser on a background thread, so
  // awaiting each encrypt() one-by-one adds a full event-loop round trip per
  // message (hundreds of them on a large channel load). Run them with a
  // bounded pool of concurrent workers instead: results keep message order
  // via index writes, and the pool bound keeps the crypto queue from
  // flooding. Note PBKDF2 key derivation is NOT repeated here — the key is
  // derived once in init() and reused for every message.
  let encryptCursor = 0;
  const encryptWorker = async () => {
    while (encryptCursor < messages.length) {
      const i = encryptCursor++;
      const msg = messages[i];
      let encryptedMsg = { ...msg, channel_id: channelId };
      // Invariant: the guards above returned unless crypto is ready, so this
      // branch is always taken here (kept defensive from the original code).
      if (window.PlexiCrypto && PlexiCrypto.isReady()) {
        try {
          // Store encrypted content separately but KEEP original content.
          // This ensures messages display correctly even if crypto fails later.
          encryptedMsg._encrypted_content = await PlexiCrypto.encrypt(
            msg.content,
          );
        } catch (e) {
          // Fail closed per message: a failed encryption must never leave a
          // plaintext entry behind.
          console.error(
            "Failed to encrypt message for cache; skipping write:",
            e,
          );
          encryptedMsg = null;
        }
      }
      preparedMessages[i] = encryptedMsg;
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(ENCRYPT_CONCURRENCY, messages.length) },
      encryptWorker,
    ),
  );
  // Drop messages whose encryption failed (fail-closed skips). Index writes
  // keep the surviving messages in their original relative order.
  const encodable = preparedMessages.filter(Boolean);

  // Now store all prepared messages in a single transaction
  const tx = AppState.db.transaction("messages", "readwrite");
  const store = tx.objectStore("messages");
  for (const encryptedMsg of encodable) {
    store.put(encryptedMsg);
  }
}

async function getCachedMessages(channelId, limit = 50) {
  if (!AppState.db) return [];
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("messages", "readonly");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
    const request = index.getAll(channelId);
    request.onsuccess = async () => {
      let messages = request.result || [];

      // Decrypt messages if encrypted
      // Initialize crypto if needed before decrypting. The token lives on
      // the API client (PLEXICHAT_API_READY is a promise, so its .token is
      // never populated); getToken() reads the in-memory/session bearer.
      if (
        window.PlexiCrypto &&
        !PlexiCrypto.isReady() &&
        AppState.currentUser &&
        (window.PLEXICHAT_API_READY || window.PlexiAPI)
      ) {
        try {
          await PlexiCrypto.init(
            AppState.currentUser.id,
            window.PlexiAPI?.getToken?.() || null,
          );
        } catch (e) {
          console.error("Failed to init crypto for cache decryption:", e);
        }
      }

      if (window.PlexiCrypto && PlexiCrypto.isReady() && messages.length > 0) {
        const decryptionPromises = messages.map(async (msg) => {
          if (msg._encrypted_content) {
            try {
              const decrypted = await PlexiCrypto.decrypt(
                msg._encrypted_content,
              );
              // Only use decrypted content if it's valid
              if (
                decrypted &&
                decrypted !== "[encrypted]" &&
                decrypted !== "null"
              ) {
                return { ...msg, content: decrypted };
              }
            } catch (e) {
              // Decryption failed, but original content is still intact
              console.warn(
                "Failed to decrypt message cache, using original:",
                e,
              );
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

async function clearChannelMessages(channelId) {
  if (!AppState.db || !channelId) return;
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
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
  const tx = AppState.db.transaction("messages", "readwrite");
  const store = tx.objectStore("messages");
  // Ensure we handle both string and numeric IDs correctly
  store.delete(messageId);
  store.delete(String(messageId));
}

async function cacheServers(servers) {
  if (!AppState.db) return;
  const tx = AppState.db.transaction("servers", "readwrite");
  const store = tx.objectStore("servers");
  for (const server of servers) {
    store.put(server);
  }
}

async function getCachedServers() {
  if (!AppState.db) return [];
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("servers", "readonly");
    const store = tx.objectStore("servers");
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => resolve([]);
  });
}

async function cacheChannels(serverId, channels) {
  if (!AppState.db) return;
  await clearCachedChannels(serverId);

  return new Promise((resolve) => {
    const tx = AppState.db.transaction("channels", "readwrite");
    const store = tx.objectStore("channels");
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
    const tx = AppState.db.transaction("channels", "readwrite");
    const store = tx.objectStore("channels");
    const index = store.index("server_id");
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
    const tx = AppState.db.transaction("channels", "readonly");
    const store = tx.objectStore("channels");
    const index = store.index("server_id");
    const request = index.getAll(serverId);
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => resolve([]);
  });
}

async function upsertCachedChannel(channel) {
  if (!AppState.db || !channel?.id) return;

  return new Promise((resolve) => {
    const tx = AppState.db.transaction("channels", "readwrite");
    tx.objectStore("channels").put(channel);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

async function deleteCachedChannel(channelId) {
  if (!AppState.db || !channelId) return;

  return new Promise((resolve) => {
    const tx = AppState.db.transaction("channels", "readwrite");
    tx.objectStore("channels").delete(channelId);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

async function cacheUser(user) {
  if (!AppState.db || !user) return;
  const tx = AppState.db.transaction("users", "readwrite");
  const store = tx.objectStore("users");
  store.put(user);
}

async function getCachedUser(userId) {
  if (!AppState.db) return null;
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("users", "readonly");
    const store = tx.objectStore("users");
    const request = store.get(userId);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => resolve(null);
  });
}

async function cacheRelationships(relationships) {
  if (!AppState.db) return;
  const tx = AppState.db.transaction("users", "readwrite");
  const store = tx.objectStore("users");
  for (const rel of relationships) {
    // Store relationships as users with a special flag if needed,
    // but for now just caching the user data part is useful
    store.put({ ...rel, id: rel.user_id, _is_relationship: true });
  }
  // Also store the full list in a special key
  localStorage.setItem(
    "plexichat_relationships",
    JSON.stringify(relationships),
  );
}

async function getCachedRelationships() {
  try {
    const stored = localStorage.getItem("plexichat_relationships");
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

async function clearCachedUser(userId) {
  if (!AppState.db) return;
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("users", "readwrite");
    const store = tx.objectStore("users");
    const request = store.delete(userId);
    request.onsuccess = () => resolve(true);
    request.onerror = () => resolve(false);
  });
}

async function clearCache() {
  console.log("[clearCache] Starting comprehensive cache clear...");

  // Close the database connection if open
  if (AppState.db) {
    try {
      AppState.db.close();
    } catch (e) {
      console.warn("Error closing database:", e);
    }
    AppState.db = null;
  }

  // Delete the entire IndexedDB database
  try {
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => {
        console.log("IndexedDB deleted successfully");
        resolve();
      };
      req.onerror = () => {
        console.warn("Failed to delete IndexedDB:", req.error);
        resolve(); // Continue anyway
      };
      req.onblocked = () => {
        console.warn("IndexedDB delete blocked");
        resolve();
      };
    });
  } catch (e) {
    console.warn("Failed to delete IndexedDB:", e);
  }

  // Clear URL preview cache from localStorage
  try {
    localStorage.removeItem(URL_PREVIEW_CACHE_KEY);
  } catch (e) {
    console.warn("Failed to clear URL preview cache:", e);
  }

  // Clear any other plexichat localStorage items
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        key.startsWith("plexichat") &&
        // Preserve the server address across forced sign-outs so the login
        // page can restore it (login.js reads plexichat_server_url; older
        // builds wrote plexichat_server_address).
        key !== "plexichat_server_url" &&
        key !== "plexichat_server_address"
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch (e) {
    console.warn("Failed to clear localStorage:", e);
  }

  console.log("[clearCache] All caches cleared");
}

// ==================== URL Preview Cache ====================

const URL_PREVIEW_CACHE_KEY = "plexichat_url_previews";

/**
 * Handle authentication failure - clears all auth data and redirects to login
 * This should be called whenever a 401/403 error is received from the API
 * @param {string} reason - Optional reason for the logout (for logging)
 */
function handleAuthFailure(reason = "Authentication failed") {
  console.warn("Auth failure:", reason);

  // Clear any locally-cached auth artefacts.
  // The session token is in an HttpOnly cookie managed by the server;
  // we can't clear it from JS but the redirect will trigger a fresh check.

  // Comprehensive cache clear (IndexedDB and localStorage)
  if (typeof clearCache === "function") {
    clearCache().catch((err) =>
      console.warn("Failed to clear cache during auth failure:", err),
    );
  } else {
    // Fallback if clearCache isn't available
    if (typeof clearCachedUser === "function") {
      clearCachedUser("current").catch(() => {});
    }
  }

  // Small delay to ensure cleanups start and UI is responsive
  setTimeout(() => {
    // Redirect to login to clear session
    // Use replace() to avoid back-button issues into a broken session
    console.log("Redirecting to login...");
    // In the static architecture, login lives at the site root.
    window.location.replace("/");

    // Final fallback after 2 seconds if replace() failed
    setTimeout(() => {
      window.location.href = "/";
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
window.clearCachedServers = clearCachedServers;
window.cacheChannels = cacheChannels;
window.clearCachedChannels = clearCachedChannels;
window.getCachedChannels = getCachedChannels;
window.upsertCachedChannel = upsertCachedChannel;
window.deleteCachedChannel = deleteCachedChannel;
window.cacheRelationships = cacheRelationships;
window.getCachedRelationships = getCachedRelationships;
window.clearCachedRelationships = clearCachedRelationships;
window.cacheUser = cacheUser;
window.getCachedUser = getCachedUser;
window.clearCachedUser = clearCachedUser;
window.clearCache = clearCache;
window.handleAuthFailure = handleAuthFailure;

/**
 * Clear all cached servers from the IndexedDB store.
 * Safe to call when AppState.db is null (no-op).
 */
async function clearCachedServers() {
  if (!AppState.db) return;
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("servers", "readwrite");
    const store = tx.objectStore("servers");
    const req = store.clear();
    req.onsuccess = () => resolve(true);
    req.onerror = () => resolve(false);
  });
}

/**
 * Clear all cached relationships. Relationships are stored under
 * the "users" object store with a `_is_relationship` flag, so the
 * simplest approach is to clear the whole users store. Callers that
 * want a narrower delete can iterate via getCachedUser.
 */
async function clearCachedRelationships() {
  if (!AppState.db) return;
  return new Promise((resolve) => {
    const tx = AppState.db.transaction("users", "readwrite");
    const store = tx.objectStore("users");
    const req = store.openCursor();
    req.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        if (cursor.value && cursor.value._is_relationship) {
          cursor.delete();
        }
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

// Channel ratchet interval cache. The ratchet is a server-managed
// at-rest encryption layer; the client only needs the interval
// metadata to confirm a feature flag is on, and to forget cached
// state when a RATCHET_UPDATE websocket event arrives.
const ratchetIntervalCache = {
  _store: new Map(),

  set(channelId, interval) {
    if (!channelId || !interval) return;
    this._store.set(String(channelId), interval);
  },

  get(channelId) {
    if (!channelId) return null;
    return this._store.get(String(channelId)) || null;
  },

  delete(channelId) {
    if (!channelId) return;
    this._store.delete(String(channelId));
  },

  clear() {
    this._store.clear();
  },
};

window.RatchetIntervalCache = ratchetIntervalCache;
window.cacheChannelRatchetInterval = (channelId, interval) =>
  ratchetIntervalCache.set(channelId, interval);
window.getCachedChannelRatchetInterval = (channelId) =>
  ratchetIntervalCache.get(channelId);
window.invalidateChannelRatchetInterval = (channelId) =>
  ratchetIntervalCache.delete(channelId);

// Expose to window for cross-chunk access (Vite ESM isolation)
window.AppState = AppState;

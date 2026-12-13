import {
  DB_NAME_BASE,
  DB_VERSION,
  DB_OPEN_TIMEOUT_MS,
  ENCRYPT_CONCURRENCY,
  MESSAGE_CACHE_CAP_PER_CHANNEL,
  RELATIONSHIP_STORE,
  getNamespacedDBName as _getNamespacedDBName,
  getRelationshipStorageKey as _getRelationshipStorageKey,
  normalizeMessageRecord,
  sortByNormalizedCreatedAt,
} from "./state-helpers.js";
import {
  evictMessagesByIds as _evictMessagesByIds,
  enforceMessageCap as _enforceMessageCap,
  evictExpiredMessages as _evictExpiredMessages,
} from "./state/eviction.js";
import { ratchetIntervalCache } from "./state/ratchet.js";
import { clearCacheImpl, clearCachedRelationshipsImpl } from "./state/clear.js";

function evictMessagesByIds(ids) { return _evictMessagesByIds(AppState, ids); }
function enforceMessageCap(channelId) { return _enforceMessageCap(AppState, channelId); }
function evictExpiredMessages(channelId) { return _evictExpiredMessages(AppState, channelId); }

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
  currentInviteChannelId: null,
  unreadCounts: {},
  lastRead: {},
  currentUserStatus: "online",
  messagingSettings: {
    read_receipts_enabled: true,
    typing_indicators_enabled: true,
    compact_messages_enabled: true,
  },
};

function getNamespacedDBName(userId) {
  if (userId) return `${DB_NAME_BASE}:${String(userId)}`;
  return _getNamespacedDBName(AppState);
}
const DB_NAME = DB_NAME_BASE; // legacy export; use getNamespacedDBName() for opens/deletes

function getRelationshipStorageKey(userId) {
  if (userId) return `plexichat_relationships:${String(userId)}`;
  return _getRelationshipStorageKey(AppState);
}

function _awaitTx(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}
void _awaitTx;

window.initDB = initDB;
async function initDB() {
  const namespacedName = getNamespacedDBName();
  return new Promise((resolve) => {
    let request;
    let settled = false;
    let pendingDb = null;
    const settle = (result = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      // If we timed out but the open later succeeded, close the leaked connection
      if (pendingDb && result === null) {
        try {
          pendingDb.close();
        } catch {}
        if (AppState.db === pendingDb) AppState.db = null;
      }
      resolve(result);
    };

    const timeoutId = window.setTimeout(() => {
      console.warn("IndexedDB open timed out; continuing without cache.");
      settle(null);
    }, DB_OPEN_TIMEOUT_MS);

    try {
      request = indexedDB.open(namespacedName, DB_VERSION);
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
      pendingDb = db;
      if (settled) {
        // Already timed out — don't adopt leaked connection (L1 fix)
        try {
          db.close();
        } catch {}
        return;
      }
      AppState.db = db;
      AppState._dbName = namespacedName;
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
      const oldVersion = event.oldVersion;
      const tx = event.target.transaction;

      if (!db.objectStoreNames.contains("messages")) {
        const msgStore = db.createObjectStore("messages", { keyPath: "id" });
        msgStore.createIndex("channel_id", "channel_id", { unique: false });
        msgStore.createIndex("created_at", "created_at", { unique: false });
      } else if (oldVersion < 3) {
        // Ensure indexes exist on upgrade
        const msgStore = tx.objectStore("messages");
        if (!msgStore.indexNames.contains("channel_id")) {
          msgStore.createIndex("channel_id", "channel_id", { unique: false });
        }
        if (!msgStore.indexNames.contains("created_at")) {
          msgStore.createIndex("created_at", "created_at", { unique: false });
        }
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

      if (!db.objectStoreNames.contains(RELATIONSHIP_STORE)) {
        db.createObjectStore(RELATIONSHIP_STORE, { keyPath: "id" });
      }

      // M2 migration: normalize existing message records and disambiguate id drift
      if (oldVersion > 0 && oldVersion < 3 && db.objectStoreNames.contains("messages")) {
        const msgStore = tx.objectStore("messages");
        const cursorReq = msgStore.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const val = cursor.value;
          const normalized = normalizeMessageRecord(val);
          let needsPut = false;
          if (String(val.id) !== normalized.id) needsPut = true;
          if (val.created_at !== normalized.created_at) needsPut = true;
          if (val.edited_at === undefined || val.edited === undefined) needsPut = true;
          // If plaintext and encrypted coexisted, strip plaintext on migration (C1)
          if (val._encrypted_content && val.content) {
            // Keep only ciphertext; content will be reconstructed on read
            delete normalized.content;
            needsPut = true;
          }
          if (needsPut) {
            // If id changed string-wise, delete old key first then put normalized
            if (String(val.id) !== normalized.id) {
              cursor.delete();
              msgStore.put(normalized);
            } else {
              cursor.update(normalized);
            }
          }
          cursor.continue();
        };
      }

      // M3 migration: move _is_relationship entries from users to relationships store
      if (oldVersion > 0 && oldVersion < 3 && db.objectStoreNames.contains("users") && db.objectStoreNames.contains(RELATIONSHIP_STORE)) {
        const userStore = tx.objectStore("users");
        const relStore = tx.objectStore(RELATIONSHIP_STORE);
        const cursorReq = userStore.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const val = cursor.value;
          if (val && val._is_relationship) {
            relStore.put(val);
            cursor.delete();
          }
          cursor.continue();
        };
      }
    };
  });
}

function _isDbNamespacedForCurrentUser() {
  if (!AppState.db || !AppState._dbName) return true;
  return AppState._dbName === getNamespacedDBName();
}
void _isDbNamespacedForCurrentUser;

async function ensureDbForCurrentUser() {
  const expected = getNamespacedDBName();
  if (!AppState.db) {
    if (AppState.currentUser?.id) {
      await window.initDB();
    }
    return;
  }
  if (AppState._dbName !== expected) {
    try {
      AppState.db.close();
    } catch {}
    AppState.db = null;
    AppState._dbName = null;
    await window.initDB();
  }
}

async function cacheMessages(channelId, messages) {
  await ensureDbForCurrentUser();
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
      // C1: keep ONLY ciphertext — never store plaintext content at rest
      let encryptedMsg = { ...msg, channel_id: String(channelId) };
      encryptedMsg = normalizeMessageRecord(encryptedMsg);
      if (window.PlexiCrypto && PlexiCrypto.isReady()) {
        try {
          const enc = await PlexiCrypto.encrypt(msg.content);
          // Store ciphertext and REMOVE plaintext
          encryptedMsg._encrypted_content = enc;
          delete encryptedMsg.content;
          // Also strip any other plaintext-carrying fields if they mirror content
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
  if (encodable.length === 0) return;

  // H1: await durability with tx.oncomplete/onerror
  await new Promise((resolve, reject) => {
    const tx = AppState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("cacheMessages tx failed"));
    tx.onabort = () => reject(tx.error || new Error("cacheMessages tx aborted"));
    for (const encryptedMsg of encodable) {
      const req = store.put(encryptedMsg);
      req.onerror = () => {
        console.warn("cacheMessages put failed for", encryptedMsg.id, req.error);
      };
    }
  }).catch((e) => {
    console.error("cacheMessages transaction failed:", e);
    throw e;
  });

  // H4: enforce LRU cap and TTL eviction per channel after write
  try {
    await enforceMessageCap(String(channelId));
    await evictExpiredMessages(String(channelId));
  } catch (e) {
    console.warn("Post-write eviction failed:", e);
  }
}

async function getCachedMessages(channelId, limit = 50) {
  await ensureDbForCurrentUser();
  if (!AppState.db) return [];
  const boundedLimit = Math.min(Math.max(limit, 1), MESSAGE_CACHE_CAP_PER_CHANNEL);
  // H4: bounded read via cursor — avoid materializing entire channel history
  const rawMessages = await new Promise((resolve) => {
    const msgs = [];
    const tx = AppState.db.transaction("messages", "readonly");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
    // Use index iteration; limit via cursor count rather than getAll()
    const range = IDBKeyRange.only(String(channelId));
    const cursorReq = index.openCursor(range, "prev");
    let count = 0;
    cursorReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor || count >= boundedLimit) {
        resolve(msgs);
        return;
      }
      msgs.push(cursor.value);
      count++;
      cursor.continue();
    };
    cursorReq.onerror = () => resolve([]);
    tx.onerror = () => resolve(msgs);
  });

  if (rawMessages.length === 0) return [];

  // Decrypt messages if encrypted
  if (
    window.PlexiCrypto &&
    !PlexiCrypto.isReady() &&
    AppState.currentUser &&
    (window.PLEXICHAT_API_READY || window.PlexiAPI)
  ) {
    try {
      const canGetToken =
        window.PlexiAPI && typeof window.PlexiAPI.getToken === "function";
      if (canGetToken) {
        await PlexiCrypto.init(
          AppState.currentUser.id,
          window.PlexiAPI.getToken() || null,
        );
      }
    } catch (e) {
      console.error("Failed to init crypto for cache decryption:", e);
    }
  }

  const failedIds = [];
  let messages;
  if (window.PlexiCrypto && PlexiCrypto.isReady()) {
    const results = await Promise.all(
      rawMessages.map(async (msg) => {
        // C1 fail-closed: only return messages whose ciphertext decrypts
        if (!msg._encrypted_content) {
          // Zombie plaintext row from pre-fix cache — treat as undecryptable
          failedIds.push(msg.id);
          return null;
        }
        try {
          const decrypted = await PlexiCrypto.decrypt(msg._encrypted_content);
          if (
            decrypted != null &&
            decrypted !== "[encrypted]" &&
            decrypted !== "null"
          ) {
            return { ...msg, content: decrypted };
          }
          failedIds.push(msg.id);
          return null;
        } catch (e) {
          console.warn("Failed to decrypt message cache; evicting:", msg.id, e);
          failedIds.push(msg.id);
          return null;
        }
      }),
    );
    messages = results.filter(Boolean);
  } else {
    // Crypto not ready: fail closed — do not return plaintext fallback
    console.warn("PlexiCrypto not ready; refusing to return plaintext cache");
    return [];
  }

  // M1: gracefully evict undecryptable zombie rows (re-encrypt failure / rotation)
  if (failedIds.length > 0) {
    try {
      await evictMessagesByIds(failedIds);
    } catch (e) {
      console.warn("Failed to evict undecryptable rows:", e);
    }
  }

  // Normalize each timestamp once (bounded by this batch) instead of O(n log n)
  // times inside the comparator. Returns a new array, so the shared cache rows
  // are not reordered in place by this read path.
  return sortByNormalizedCreatedAt(messages).slice(-boundedLimit);
}

async function clearChannelMessages(channelId) {
  if (!AppState.db || !channelId) return false;
  return new Promise((resolve, reject) => {
    const tx = AppState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
    const request = index.openKeyCursor(IDBKeyRange.only(String(channelId)));
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("clearChannelMessages failed"));
    tx.onabort = () => reject(tx.error || new Error("clearChannelMessages aborted"));
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        store.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    request.onerror = () => reject(request.error || new Error("clearChannelMessages cursor failed"));
  }).catch((e) => {
    console.warn("clearChannelMessages failed:", e);
    return false;
  });
}

async function deleteCachedMessage(messageId) {
  if (!AppState.db || !messageId) return false;
  return new Promise((resolve, reject) => {
    const tx = AppState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("deleteCachedMessage failed"));
    tx.onabort = () => reject(tx.error || new Error("deleteCachedMessage aborted"));
    // Handle id drift: delete both string and raw forms
    const req1 = store.delete(String(messageId));
    req1.onerror = () => console.warn("deleteCachedMessage delete failed", req1.error);
    try {
      const req2 = store.delete(messageId);
      req2.onerror = () => {};
    } catch {}
  }).catch((e) => {
    console.warn("deleteCachedMessage failed:", e);
    return false;
  });
}

async function cacheServers(servers) {
  await ensureDbForCurrentUser();
  if (!AppState.db || !servers?.length) return false;
  return new Promise((resolve, reject) => {
    const tx = AppState.db.transaction("servers", "readwrite");
    const store = tx.objectStore("servers");
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("cacheServers failed"));
    tx.onabort = () => reject(tx.error || new Error("cacheServers aborted"));
    for (const server of servers) {
      const req = store.put(server);
      req.onerror = () => console.warn("cacheServers put failed", req.error);
    }
  }).catch((e) => {
    console.error("cacheServers transaction failed:", e);
    return false;
  });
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
  await ensureDbForCurrentUser();
  if (!AppState.db || !user) return false;
  return new Promise((resolve, reject) => {
    const tx = AppState.db.transaction("users", "readwrite");
    const store = tx.objectStore("users");
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("cacheUser failed"));
    tx.onabort = () => reject(tx.error || new Error("cacheUser aborted"));
    const req = store.put(user);
    req.onerror = () => console.warn("cacheUser put failed", req.error);
  }).catch((e) => {
    console.error("cacheUser transaction failed:", e);
    return false;
  });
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

/**
 * Relationship snapshots arrive from the REST API and from gateway events;
 * neither is a trusted bound. They are persisted verbatim into localStorage,
 * bypassing the size bound the guarded storage helpers enforce, and read back
 * into AppState.relationships. Normalize once on both paths so a hostile or
 * buggy payload cannot grow the stored value without limit or surface
 * non-record entries in state. The server snapshot stays authoritative.
 */
export const MAX_CACHED_RELATIONSHIPS = 5000;

/** @returns {Array<Object>} a bounded, de-duplicated list of relationship rows */
export function normalizeCachedRelationships(relationships) {
  if (!Array.isArray(relationships)) return [];
  const rows = [];
  const seen = new Set();
  for (const rel of relationships) {
    if (!rel || typeof rel !== "object" || Array.isArray(rel)) continue;
    const key = String(rel.user_id ?? "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push(rel);
    if (rows.length >= MAX_CACHED_RELATIONSHIPS) break;
  }
  return rows;
}

async function cacheRelationships(relationships) {
  await ensureDbForCurrentUser();
  const rels = normalizeCachedRelationships(relationships);
  // H3: namespace localStorage key per user; encrypt if crypto ready
  const relKey = getRelationshipStorageKey();
  // Prefer dedicated relationships store (M3) — avoids colliding with users store
  if (AppState.db) {
    await new Promise((resolve, reject) => {
      const storeName = AppState.db.objectStoreNames.contains(RELATIONSHIP_STORE)
        ? RELATIONSHIP_STORE
        : "users";
      const tx = AppState.db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("cacheRelationships tx failed"));
      tx.onabort = () => reject(tx.error || new Error("cacheRelationships tx aborted"));
      for (const rel of rels) {
        const rec = { ...rel, id: String(rel.user_id), _is_relationship: true };
        const req = store.put(rec);
        req.onerror = () => console.warn("cacheRelationships put failed", req.error);
      }
      // If using legacy users store, the migration will move them later
    }).catch((e) => console.warn("cacheRelationships IndexedDB failed:", e));
  }
  // Also store in namespaced localStorage; encrypt consistent with message cache when possible
  try {
    let payload = JSON.stringify(rels);
    if (window.PlexiCrypto && PlexiCrypto.isReady()) {
      try {
        payload = await PlexiCrypto.encrypt(payload);
      } catch (e) {
        console.warn("Failed to encrypt relationships for localStorage:", e);
      }
    }
    localStorage.setItem(relKey, payload);
    // Remove legacy global key to avoid cross-account leak
    if (relKey !== "plexichat_relationships") {
      try {
        localStorage.removeItem("plexichat_relationships");
      } catch {}
    }
  } catch (e) {
    console.warn("Failed to write relationships to localStorage:", e);
  }
  return true;
}

async function getCachedRelationships() {
  const relKey = getRelationshipStorageKey();
  const tryParse = async (raw) => {
    if (raw == null) return null;
    // Every decoded value is an untrusted snapshot: bound and shape-check it
    // before it can become AppState.relationships.
    const decode = (value) => {
      try {
        return normalizeCachedRelationships(typeof value === "string" ? JSON.parse(value) : value);
      } catch {
        return [];
      }
    };
    // Detect encrypted payload
    if (typeof raw === "string" && raw.startsWith("ENC:C")) {
      if (window.PlexiCrypto && PlexiCrypto.isReady()) {
        try {
          const dec = await PlexiCrypto.decrypt(raw);
          if (dec != null) return decode(dec);
        } catch {
          return [];
        }
      }
      // Encrypted but crypto not ready — fail closed, return empty rather than stale plaintext
      return [];
    }
    return decode(raw);
  };
  try {
    // Prefer namespaced key, then fallback to IndexedDB store, then legacy global key (migrate)
    let raw = null;
    try {
      raw = localStorage.getItem(relKey);
    } catch {}
    if (raw != null) {
      const parsed = await tryParse(raw);
      if (parsed != null) return parsed;
    }
    // Try IndexedDB relationships store
    if (AppState.db && AppState.db.objectStoreNames.contains(RELATIONSHIP_STORE)) {
      const fromDb = await new Promise((resolve) => {
        const tx = AppState.db.transaction(RELATIONSHIP_STORE, "readonly");
        const store = tx.objectStore(RELATIONSHIP_STORE);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      if (fromDb.length > 0) {
        // Return as relationship list shape, with the same bound as storage.
        return normalizeCachedRelationships(
          fromDb.map((r) => ({ ...r, user_id: r.user_id || r.id })),
        );
      }
    }
    // Legacy fallback: check old global key and migrate to namespaced
    let legacy = null;
    try {
      legacy = localStorage.getItem("plexichat_relationships");
    } catch {}
    if (legacy != null && relKey !== "plexichat_relationships") {
      const parsed = await tryParse(legacy);
      if (parsed && parsed.length) {
        // Migrate to namespaced key. Re-serialize the bounded, validated value
        // so the legacy key's unbounded payload is not copied forward.
        try {
          localStorage.setItem(relKey, JSON.stringify(parsed));
          localStorage.removeItem("plexichat_relationships");
        } catch {}
        return parsed;
      }
    }
    return [];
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
  return clearCacheImpl(AppState, DB_NAME);
}

// ==================== Batched state updates ====================

/**
 * High-frequency gateway dispatches mutate AppState in bursts. Without a
 * batch boundary each mutation notifies every subscriber synchronously, so a
 * 200-frame presence/typing burst becomes 200 re-render passes back-to-back.
 * A producer opens one scope, marks the coarse scopes it touched, and every
 * subscriber is notified exactly once when the scope closes. Nesting is
 * supported: only the outermost end() emits.
 *
 * This facility is deliberately dumb — it does not know about fetch or the
 * DOM — so both the WebSocket ingress and any UI producer can share it.
 */
const _batchState = {
  depth: 0,
  dirty: new Set(),
  listeners: new Set(),
  batches: 0,
  notifications: 0,
  coalescedScopes: 0,
};

function _notifyStateBatch(scopes) {
  _batchState.notifications += 1;
  for (const listener of _batchState.listeners) {
    try {
      listener(scopes);
    } catch (e) {
      console.warn("state batch listener failed:", e);
    }
  }
}

/** Subscribe to completed state batches. Returns an unsubscribe function. */
function onStateBatch(listener) {
  if (typeof listener !== "function") return () => {};
  _batchState.listeners.add(listener);
  return () => _batchState.listeners.delete(listener);
}

/**
 * Record that a scope changed. Inside a batch this is O(1) and deferred; a
 * standalone call notifies immediately so non-batched producers keep working.
 */
function markStateDirty(scope) {
  const key = scope == null ? "*" : String(scope);
  if (_batchState.depth === 0) {
    _notifyStateBatch([key]);
    return;
  }
  _batchState.dirty.add(key);
}

function beginStateBatch() {
  _batchState.depth += 1;
  return _batchState.depth;
}

/** @returns {number} remaining depth (0 means listeners were notified). */
function endStateBatch() {
  if (_batchState.depth === 0) return 0;
  _batchState.depth -= 1;
  if (_batchState.depth > 0) return _batchState.depth;
  _batchState.batches += 1;
  _batchState.coalescedScopes += _batchState.dirty.size;
  const scopes = Array.from(_batchState.dirty);
  _batchState.dirty.clear();
  if (scopes.length) _notifyStateBatch(scopes);
  return 0;
}

function getStateBatchStats() {
  return {
    depth: _batchState.depth,
    batches: _batchState.batches,
    notifications: _batchState.notifications,
    coalescedScopes: _batchState.coalescedScopes,
    pendingScopes: _batchState.dirty.size,
    listeners: _batchState.listeners.size,
  };
}

function resetStateBatchStats() {
  _batchState.depth = 0;
  _batchState.dirty.clear();
  _batchState.batches = 0;
  _batchState.notifications = 0;
  _batchState.coalescedScopes = 0;
}

// ==================== URL Preview Cache ====================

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
window.ensureDbForCurrentUser = ensureDbForCurrentUser;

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

async function clearCachedRelationships() {
  return clearCachedRelationshipsImpl(AppState, getRelationshipStorageKey);
}

// Channel ratchet interval cache (extracted to state/ratchet.js)


window.RatchetIntervalCache = ratchetIntervalCache;
window.cacheChannelRatchetInterval = (channelId, interval) =>
  ratchetIntervalCache.set(channelId, interval);
window.getCachedChannelRatchetInterval = (channelId) =>
  ratchetIntervalCache.get(channelId);
window.invalidateChannelRatchetInterval = (channelId) =>
  ratchetIntervalCache.delete(channelId);

// Expose to window for cross-chunk access (Vite ESM isolation)
window.AppState = AppState;

// Batched-state public surface (used by websocket.js ingress and testable in
// isolation). Kept off the AppState data object so it never serialises into
// snapshots or the cache.
window.StateBatching = {
  beginStateBatch,
  endStateBatch,
  markStateDirty,
  onStateBatch,
  getStateBatchStats,
  resetStateBatchStats,
};

// ==================== Id indexes for state lookups ====================

/**
 * Map-backed id index over the array-shaped collections in AppState. The old
 * hot paths used Array.prototype.find/findIndex on every inbound event — O(n)
 * per lookup over thousands of messages/members/channels. This index is built
 * once and then kept in sync by the upsert/remove helpers, giving O(1) lookup.
 */
class EntityIndex {
  constructor(name, idKey = 'id', idFrom = null) {
    this.name = name;
    this.idKey = idKey;
    this.idFrom = idFrom || ((e) => e && e[idKey]);
    this.byId = new Map();      // id string -> entity
    this.location = new Map();  // id string -> { containerKey, index }
  }

  static key(id) {
    return id === null || id === undefined ? null : String(id);
  }

  get(id) {
    return this.byId.get(EntityIndex.key(id)) || null;
  }

  has(id) {
    return this.byId.has(EntityIndex.key(id));
  }

  get size() {
    return this.byId.size;
  }

  clear() {
    this.byId.clear();
    this.location.clear();
  }

  /** Rebuild from a `{ containerKey: Entity[] }` map in O(total entities). */
  rebuild(grouped) {
    this.clear();
    for (const [containerKey, list] of Object.entries(grouped || {})) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        const key = EntityIndex.key(this.idFrom(entity));
        if (key === null) continue;
        this.byId.set(key, entity);
        this.location.set(key, { containerKey, index: i });
      }
    }
  }

  _list(grouped, containerKey) {
    // Container keys come from server-supplied ids (server_id / channel_id) and
    // land on plain `{}` maps in AppState. A key such as "__proto__",
    // "constructor" or "toString" otherwise resolves to an inherited, non-array
    // value and the caller's `.findIndex()`/`.push()` throws (remote DoS), while
    // `grouped['__proto__'] = []` invokes the inherited setter and reparents the
    // whole map. Read only own properties and materialize the bucket with
    // defineProperty, which writes a real own key even for "__proto__".
    if (
      !Object.prototype.hasOwnProperty.call(grouped, containerKey) ||
      !Array.isArray(grouped[containerKey])
    ) {
      Object.defineProperty(grouped, containerKey, {
        value: [],
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    return grouped[containerKey];
  }

  /** Insert or replace an entity in O(1) amortized, preserving array position. */
  upsert(containerKey, entity, grouped) {
    const key = EntityIndex.key(this.idFrom(entity));
    if (key === null || !entity) return null;
    const list = this._list(grouped, containerKey);
    const loc = this.location.get(key);
    if (loc && loc.containerKey === containerKey &&
        list[loc.index] === this.byId.get(key)) {
      list[loc.index] = entity; // in-place replace, same position
    } else if (!loc) {
      // A brand-new id: byId/location are written together for every indexed
      // entity, so nothing with this key can already be in the bucket. The
      // findIndex() below would scan the whole list and always miss, making a
      // burst of N appends O(N^2); append directly instead.
      list.push(entity);
      this.location.set(key, { containerKey, index: list.length - 1 });
    } else {
      const idx = list.findIndex(
        (e) => EntityIndex.key(this.idFrom(e)) === key,
      );
      if (idx >= 0) list[idx] = entity;
      else list.push(entity);
      this.location.set(key, {
        containerKey,
        index: idx >= 0 ? idx : list.length - 1,
      });
    }
    this.byId.set(key, entity);
    return entity;
  }

  /** Remove by id in O(1) via swap-pop, repairing the moved entity's slot. */
  remove(id, grouped) {
    const key = EntityIndex.key(id);
    if (key === null) return false;
    const loc = this.location.get(key);
    if (!loc) return false;
    const list = this._list(grouped, loc.containerKey);
    const last = list.length - 1;
    if (loc.index >= 0 && loc.index <= last) {
      const moved = list[last];
      if (loc.index !== last) {
        list[loc.index] = moved;
        const movedKey = EntityIndex.key(this.idFrom(moved));
        if (movedKey !== null && this.location.has(movedKey)) {
          this.location.set(movedKey, {
            containerKey: loc.containerKey,
            index: loc.index,
          });
        }
      }
      list.pop();
    }
    this.byId.delete(key);
    this.location.delete(key);
    return true;
  }
}

const stateIndexes = {
  channels: new EntityIndex('channels', 'id'),
  users: new EntityIndex('users', 'id', (e) => e && (e.user_id ?? e.id)),
  messages: new EntityIndex('messages', 'id'),
};

let indexesDirty = true;

function rebuildStateIndexes() {
  stateIndexes.channels.rebuild(AppState.channels);
  stateIndexes.users.rebuild(AppState.members);
  stateIndexes.messages.rebuild(AppState.messages);
  // The signed-in user and relationships are keyed by user id too; they live
  // outside the per-server member arrays but must still resolve in O(1).
  if (AppState.currentUser && AppState.currentUser.id != null) {
    stateIndexes.users.byId.set(String(AppState.currentUser.id), AppState.currentUser);
  }
  for (const rel of AppState.relationships || []) {
    if (rel && rel.user_id != null) {
      stateIndexes.users.byId.set(String(rel.user_id), rel);
    }
  }
  indexesDirty = false;
  return getStateIndexStats();
}

/** Force a rebuild on the next lookup (call after bulk external mutations). */
function invalidateStateIndexes() {
  indexesDirty = true;
}

function ensureStateIndexes() {
  if (indexesDirty) rebuildStateIndexes();
}

// A completed state batch is the natural refresh boundary: index once per
// burst, not once per inbound frame.
onStateBatch(() => { indexesDirty = true; });

function getChannelById(id) { ensureStateIndexes(); return stateIndexes.channels.get(id); }
function getUserById(id) { ensureStateIndexes(); return stateIndexes.users.get(id); }
function getMessageById(id) { ensureStateIndexes(); return stateIndexes.messages.get(id); }

function upsertChannel(serverId, channel) {
  ensureStateIndexes();
  return stateIndexes.channels.upsert(serverId, channel, AppState.channels);
}
function upsertUser(serverId, user) {
  ensureStateIndexes();
  return stateIndexes.users.upsert(serverId, user, AppState.members);
}
function upsertMessage(channelId, message) {
  ensureStateIndexes();
  return stateIndexes.messages.upsert(channelId, message, AppState.messages);
}
function removeChannelById(id) {
  ensureStateIndexes();
  return stateIndexes.channels.remove(id, AppState.channels);
}
function removeUserById(id) {
  ensureStateIndexes();
  return stateIndexes.users.remove(id, AppState.members);
}
function removeMessageById(id) {
  ensureStateIndexes();
  return stateIndexes.messages.remove(id, AppState.messages);
}

function getStateIndexStats() {
  return {
    channels: stateIndexes.channels.size,
    users: stateIndexes.users.size,
    messages: stateIndexes.messages.size,
    dirty: indexesDirty,
  };
}

window.StateIndex = {
  EntityIndex,
  stateIndexes,
  rebuildStateIndexes,
  invalidateStateIndexes,
  getChannelById,
  getUserById,
  getMessageById,
  upsertChannel,
  upsertUser,
  upsertMessage,
  removeChannelById,
  removeUserById,
  removeMessageById,
  getStateIndexStats,
};
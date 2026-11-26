/**
 * Local ``.plexisum`` file cache.
 *
 * Persists downloaded workbook files (raw container bytes) in IndexedDB keyed
 * by workbook id + revision so a workbook can be cold-opened offline. The bytes
 * are opened with SQLite WASM (``sqlite-wasm.js``) and read through
 * ``plexisum-file.js`` — this module is only the durable byte store.
 */

const DB_NAME = 'plexisum-local-cache';
const DB_VERSION = 1;
const STORE_NAME = 'workbooks';

// The cache is a convenience, not a mirror: bound IndexedDB usage by count and
// total bytes, evicting least-recently-used workbooks (never the one just
// written). Tests mutate these limits to exercise eviction cheaply.
export const CACHE_LIMITS = {
    count: 10,
    totalBytes: 128 * 1024 * 1024,
};

function openDb() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('revision', 'revision', { unique: false });
                store.createIndex('updated_at', 'updated_at', { unique: false });
            }
        };
        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

/**
 * @typedef {Object} CachedWorkbook
 * @property {string|number} id
 * @property {number} revision
 * @property {string} title
 * @property {number} updated_at
 * @property {Uint8Array} bytes
 */

/** @returns {Promise<Array<{id: string|number, revision: number, title: string, updated_at: number}>>} */
export async function listCachedWorkbooks() {
    const db = await openDb();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.getAll();
            request.onsuccess = () => {
                const rows = (request.result || []).map((row) => ({
                    id: row.id,
                    revision: Number(row.revision) || 0,
                    title: row.title || 'Untitled workbook',
                    updated_at: Number(row.updated_at) || 0,
                }));
                resolve(rows.sort((a, b) => b.updated_at - a.updated_at));
            };
            request.onerror = (event) => reject(event.target.error);
        });
    } finally {
        db.close();
    }
}

/** @returns {Promise<CachedWorkbook|null>} */
export async function getCachedWorkbook(id) {
    const db = await openDb();
    try {
        const row = await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.get(String(id));
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = (event) => reject(event.target.error);
        });
        if (!row) return null;
        return {
            id: row.id,
            revision: Number(row.revision) || 0,
            title: row.title || 'Untitled workbook',
            updated_at: Number(row.updated_at) || 0,
            bytes: row.bytes,
        };
    } finally {
        db.close();
    }
}

/**
 * Evict the least-recently-updated workbooks until the cache fits the count /
 * total-bytes budget. The workbook that was just written is never evicted.
 * @returns {Promise<void>}
 */
async function enforceCacheLimits(db, savedId) {
    await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.getAll();
        request.onsuccess = () => {
            const rows = (request.result || []).sort(
                (a, b) => (Number(a.updated_at) || 0) - (Number(b.updated_at) || 0),
            );
            let totalBytes = rows.reduce((sum, row) => sum + (row.bytes?.length || 0), 0);
            let count = rows.length;
            for (const row of rows) {
                if (
                    count <= CACHE_LIMITS.count
                    && totalBytes <= CACHE_LIMITS.totalBytes
                ) {
                    break;
                }
                if (String(row.id) === String(savedId)) continue;
                store.delete(String(row.id));
                count -= 1;
                totalBytes -= row.bytes?.length || 0;
            }
        };
        request.onerror = (event) => reject(event.target.error);
        tx.oncomplete = () => resolve();
        tx.onerror = (event) => reject(event.target.error);
    });
}

/**
 * Store a workbook's file bytes, only overwriting when the incoming revision is
 * at least as new (never regress the cache). Older entries beyond the LRU/
 * size budget are evicted, oldest first.
 * @param {string|number} id
 * @param {number} revision
 * @param {string} title
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {Promise<boolean>} true when the cache was updated
 */
export async function putCachedWorkbook(id, revision, title, bytes) {
    const incoming = Number(revision) || 0;
    const existing = await getCachedWorkbook(id);
    if (existing && existing.revision > incoming) return false;
    const db = await openDb();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const record = {
                id: String(id),
                revision: incoming,
                title: title || 'Untitled workbook',
                updated_at: Date.now(),
                bytes,
            };
            const request = store.put(record);
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
        await enforceCacheLimits(db, String(id));
        return true;
    } finally {
        db.close();
    }
}

/** @returns {Promise<void>} */
export async function removeCachedWorkbook(id) {
    const db = await openDb();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.delete(String(id));
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
    } finally {
        db.close();
    }
}

/** @returns {Promise<void>} */
export async function clearCachedWorkbooks() {
    const db = await openDb();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
    } finally {
        db.close();
    }
}

if (typeof window !== 'undefined') {
    window.__plexisumLocalCache = {
        listCachedWorkbooks,
        getCachedWorkbook,
        putCachedWorkbook,
        removeCachedWorkbook,
        clearCachedWorkbooks,
    };
}

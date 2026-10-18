/**
 * Local ``.plexisum`` drafts.
 *
 * Auto-saves the *edited* workbook bytes (plus, for server-linked workbooks,
 * the original baseline bytes used for diffing) so a locally-opened file
 * survives a page reload. Linked drafts are keyed by their server workbook id;
 * unlinked drafts (opened from the file picker) get a generated id and are
 * surfaced in the PlexiSum home as recoverable local drafts.
 */

const DB_NAME = 'plexisum-local-drafts';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';

// Drafts are recoverable but unbounded IndexedDB writes are not: cap both the
// number of drafts and their total byte footprint, evicting the oldest first.
// Tests mutate these limits to exercise eviction without writing real files.
export const DRAFT_LIMITS = {
    count: 20,
    totalBytes: 256 * 1024 * 1024,
};

function openDb() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('updated_at', 'updated_at', { unique: false });
            }
        };
        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

/**
 * @typedef {Object} LocalDraft
 * @property {string} id
 * @property {string} title
 * @property {boolean} linked - whether the draft maps to a server workbook id
 * @property {Uint8Array} bytes - current edited ``.plexisum`` container bytes
 * @property {Uint8Array|null} baseline - original bytes to diff against
 * @property {number} updated_at
 */

/**
 * Evict the oldest drafts until the store fits the count/bytes budget. The
 * just-saved draft is never evicted; linked (server) drafts are protected
 * alongside unlinked ones because either may still hold un-synced edits.
 * @returns {Promise<void>}
 */
async function enforceDraftLimits(db, savedId) {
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
                    count <= DRAFT_LIMITS.count
                    && totalBytes <= DRAFT_LIMITS.totalBytes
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

/** @returns {Promise<void>} */
export async function saveDraft(draft) {
    const db = await openDb();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const record = {
                id: String(draft.id),
                title: draft.title || 'Untitled workbook',
                linked: Boolean(draft.linked),
                bytes: draft.bytes,
                baseline: draft.baseline ?? null,
                updated_at: Date.now(),
            };
            const request = store.put(record);
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
        await enforceDraftLimits(db, String(draft.id));
    } finally {
        db.close();
    }
}

/** @returns {Promise<LocalDraft|null>} */
export async function getDraft(id) {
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
            title: row.title || 'Untitled workbook',
            linked: Boolean(row.linked),
            bytes: row.bytes,
            baseline: row.baseline ?? null,
            updated_at: Number(row.updated_at) || 0,
        };
    } finally {
        db.close();
    }
}

/** @returns {Promise<Array<{id: string, title: string, linked: boolean, updated_at: number}>>} */
export async function listDrafts() {
    const db = await openDb();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.getAll();
            request.onsuccess = () => {
                const rows = (request.result || []).map((row) => ({
                    id: row.id,
                    title: row.title || 'Untitled workbook',
                    linked: Boolean(row.linked),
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

/** @returns {Promise<void>} */
export async function removeDraft(id) {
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
export async function clearDrafts() {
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
    window.__plexisumLocalDrafts = {
        saveDraft,
        getDraft,
        listDrafts,
        removeDraft,
        clearDrafts,
    };
}

/**
 * PlexiSum Client WAL
 *
 * Stores pending edits in IndexedDB so they survive page reloads
 * and can be replayed on reconnect. On corrupt WAL, truncate and
 * continue with the base blob from server.
 */

const DB_NAME = 'plexisum-wal';
const DB_VERSION = 1;
const STORE_NAME = 'operations';

export class ClientWAL {
    constructor(workbookId) {
        this.workbookId = workbookId;
        this.db = null;
    }

    async open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(`${DB_NAME}-${this.workbookId}`, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { keyPath: 'operation_id' });
                    store.createIndex('base_revision', 'base_revision', { unique: false });
                }
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve();
            };

            request.onerror = (event) => {
                reject(event.target.error);
            };
        });
    }

    async close() {
        if (this.db) {
            this.db.close();
            this.db = null;
        }
    }

    async appendOp(op) {
        if (!this.db) throw new Error('WAL not open');
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const record = {
                operation_id: op.operation_id || `wal-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
                operation_type: op.operation_type || 'set_cell',
                base_revision: op.base_revision || 0,
                cells: op.cells || [],
                created_at: op.created_at || new Date().toISOString(),
            };
            const request = store.add(record);
            request.onsuccess = () => resolve(record);
            request.onerror = (event) => reject(event.target.error);
        });
    }

    async getPendingOps(afterRevision = 0) {
        if (!this.db) throw new Error('WAL not open');
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const index = store.index('base_revision');
            const range = IDBKeyRange.lowerBound(afterRevision, true);
            const request = index.getAll(range);
            request.onsuccess = (event) => {
                const results = event.target.result || [];
                results.sort((a, b) => a.base_revision - b.base_revision);
                resolve(results);
            };
            request.onerror = (event) => reject(event.target.error);
        });
    }

    async clear() {
        if (!this.db) throw new Error('WAL not open');
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
    }

    async validate() {
        if (!this.db) throw new Error('WAL not open');
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.openCursor();
            let lastRevision = -1;
            let valid = true;

            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (!cursor) {
                    if (!valid) {
                        this.clear().then(() => resolve({ valid: false, truncated: true }));
                    } else {
                        resolve({ valid: true });
                    }
                    return;
                }

                const op = cursor.value;
                if (!op.operation_id || !op.operation_type || op.base_revision === undefined) {
                    valid = false;
                }
                if (op.base_revision <= lastRevision) {
                    valid = false;
                }
                lastRevision = op.base_revision;

                cursor.continue();
            };

            request.onerror = (event) => reject(event.target.error);
        });
    }

    async replayOnBlob(blobBytes) {
        const pendingOps = await this.getPendingOps();
        if (pendingOps.length === 0) return blobBytes;

        console.log(`[ClientWAL] Replay of ${pendingOps.length} ops not yet implemented, returning original blob`);
        return blobBytes;
    }
}

if (typeof window !== 'undefined') {
    window.ClientWAL = ClientWAL;
}

/**
 * PlexiSum Client WAL
 *
 * Stores pending edits in IndexedDB so they survive page reloads
 * and can be replayed on reconnect. On corrupt WAL, truncate and
 * continue with the base blob from server.
 */

import { registerPlexisumDatabase } from './plexisum-local-data.js';

const DB_NAME = 'plexisum-wal';
const DB_VERSION = 1;
const STORE_NAME = 'operations';

/**
 * Validate an ordered list of pending WAL records.
 *
 * Records are sorted by base_revision by ``getPendingOps`` before this runs,
 * so validation only checks field integrity — NOT strict base_revision
 * monotonicity. The previous strict check was false-positive-prone: several
 * edits queued before the next acknowledgement all share the same
 * base_revision, so a strictly-increasing check truncated perfectly valid
 * WALs and dropped unsaved edits on reload.
 */
export function validateWalOps(ops) {
    const records = Array.isArray(ops) ? ops : [];
    const valid = records.every((op) => (
        op
        && typeof op.operation_id === 'string' && op.operation_id.length > 0
        && typeof op.operation_type === 'string' && op.operation_type.length > 0
        && op.base_revision !== undefined && op.base_revision !== null
        && Number.isFinite(Number(op.base_revision))
    ));
    return { valid, truncated: !valid };
}

export class ClientWAL {
    constructor(workbookId) {
        this.workbookId = workbookId;
        this.db = null;
    }

    async open() {
        return new Promise((resolve, reject) => {
            const dbName = `${DB_NAME}-${this.workbookId}`;
            // The account teardown deletes this database by name; WAL names
            // carry the workbook id, so they cannot be listed statically.
            registerPlexisumDatabase(dbName);
            const request = indexedDB.open(dbName, DB_VERSION);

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
                sheet_id: op.sheet_id ?? null,
                cells: op.cells || [],
                created_at: op.created_at || new Date().toISOString(),
            };
            const request = store.add(record);
            request.onsuccess = () => resolve(record);
            request.onerror = (event) => reject(event.target.error);
        });
    }

    async removeOp(operationId) {
        if (!this.db) throw new Error('WAL not open');
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.delete(String(operationId));
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
    }

    async getPendingOps(afterRevision = null) {
        if (!this.db) throw new Error('WAL not open');
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const index = store.index('base_revision');
            // Default to "all pending ops": lowerBound(0, exclusive) would
            // silently drop ops whose base_revision is 0 (a brand-new
            // workbook's first edits), losing them on replay.
            const request = afterRevision == null || Number(afterRevision) < 0
                ? index.getAll()
                : index.getAll(IDBKeyRange.lowerBound(Number(afterRevision), true));
            request.onsuccess = (event) => {
                const results = event.target.result || [];
                results.sort((a, b) => Number(a.base_revision) - Number(b.base_revision));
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
        let ops;
        try {
            ops = await this.getPendingOps();
        } catch {
            return { valid: false, truncated: false };
        }
        const result = validateWalOps(ops);
        if (!result.valid) {
            // Await the truncation so a replay started right after validate()
            // never races a still-in-flight clear().
            await this.clear();
            return { valid: false, truncated: true };
        }
        return { valid: true };
    }

    /**
     * Replay every pending op, in base_revision order, through an async apply
     * function. ``applyFn`` receives the raw record (including ``sheet_id``)
     * and must resolve true when the op is durably applied (or was already
     * applied) so it can be removed from the WAL, or false to stop and keep
     * it (and the remaining ops) for a later retry.
     */
    async replay(applyFn) {
        if (!this.db) throw new Error('WAL not open');
        const pendingOps = await this.getPendingOps();
        for (const op of pendingOps) {
            let applied = false;
            try {
                applied = Boolean(await applyFn(op));
            } catch (error) {
                console.warn('[ClientWAL] applyFn failed during replay:', error);
            }
            if (!applied) break;
            await this.removeOp(op.operation_id);
        }
        return pendingOps.length;
    }
}

if (typeof window !== 'undefined') {
    window.ClientWAL = ClientWAL;
}

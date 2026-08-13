/**
 * Unit tests for the PlexiSum client write-ahead log (IndexedDB).
 *
 * Run with: node --test tests/unit/
 *
 * A minimal in-memory IndexedDB fake exercises the real ClientWAL without a
 * browser. It covers the two WAL regressions:
 *   1. validate() used to require strictly-increasing base_revision in
 *      primary-key order, truncating legitimate WALs whose queued ops shared
 *      a base_revision (all edits before the next acknowledgement).
 *   2. getPendingOps() used to lowerBound(0, exclusive), silently dropping
 *      ops whose base_revision was 0 (a brand-new workbook's first edits).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ClientWAL, validateWalOps } from '../../src/js/suite/shared/client-wal.js';

// ── in-memory IndexedDB fake ─────────────────────────────────────────────

function createFakeIndexedDB() {
    const databases = new Map(); // dbName -> FakeDB

    function makeRequest() {
        const request = {};
        request.result = undefined;
        request.error = null;
        request.onsuccess = null;
        request.onerror = null;
        request._resolve = (result) => {
            request.result = result;
            if (request.onsuccess) request.onsuccess({ target: request });
        };
        request._reject = (error) => {
            request.error = error;
            if (request.onerror) request.onerror({ target: request });
        };
        return request;
    }

    class FakeStore {
        constructor(name, keyPath) {
            this.name = name;
            this.keyPath = keyPath;
            this.records = new Map(); // key -> record
            this.indexes = new Map();
        }

        createIndex(name, keyPath) {
            const index = {
                name,
                keyPath,
                getAll: (range) => {
                    const request = makeRequest();
                    queueMicrotask(() => {
                        let records = [...this.records.values()];
                        if (range && range.lower !== undefined) {
                            records = records.filter((record) => (
                                range.lowerOpen
                                    ? Number(record[keyPath]) > range.lower
                                    : Number(record[keyPath]) >= range.lower
                            ));
                        }
                        records.sort((a, b) => (
                            Number(a[keyPath]) - Number(b[keyPath])
                        ));
                        request._resolve(records);
                    });
                    return request;
                },
            };
            this.indexes.set(name, index);
            return index;
        }

        index(name) {
            return this.indexes.get(name);
        }

        add(record) {
            const request = makeRequest();
            queueMicrotask(() => {
                const key = record[this.keyPath];
                this.records.set(key, record);
                request._resolve(key);
            });
            return request;
        }

        delete(key) {
            const request = makeRequest();
            queueMicrotask(() => {
                this.records.delete(key);
                request._resolve(undefined);
            });
            return request;
        }

        clear() {
            const request = makeRequest();
            queueMicrotask(() => {
                this.records.clear();
                request._resolve(undefined);
            });
            return request;
        }
    }

    class FakeDB {
        constructor(name) {
            this.name = name;
            this._stores = new Map();
        }

        get objectStoreNames() {
            return { contains: (name) => this._stores.has(name) };
        }

        createObjectStore(name, options) {
            const store = new FakeStore(name, options.keyPath);
            this._stores.set(name, store);
            return store;
        }

        transaction(name) {
            return { objectStore: (storeName) => this._stores.get(storeName) };
        }

        close() {}
    }

    function open(name) {
        const request = makeRequest();
        queueMicrotask(() => {
            const db = new FakeDB(name);
            if (request.onupgradeneeded) {
                request.onupgradeneeded({ target: { result: db } });
            }
            databases.set(name, db);
            request._resolve(db);
        });
        return request;
    }

    return {
        open,
        IDBKeyRange: {
            lowerBound: (lower, openFlag = false) => ({
                lower,
                lowerOpen: openFlag,
            }),
        },
        // Exposed for tests that need to inject records directly.
        databases,
    };
}

function installFakeIDB() {
    const fake = createFakeIndexedDB();
    globalThis.indexedDB = { open: fake.open };
    globalThis.IDBKeyRange = fake.IDBKeyRange;
    return fake;
}

// ── validateWalOps (pure) ─────────────────────────────────────────────────

test('validateWalOps accepts multiple ops sharing a base_revision', () => {
    const ops = [
        { operation_id: 'op-a', operation_type: 'set_cell', base_revision: 5, cells: [] },
        { operation_id: 'op-b', operation_type: 'set_cell', base_revision: 5, cells: [] },
        { operation_id: 'op-c', operation_type: 'set_format', base_revision: 6, cells: [] },
    ];
    assert.deepEqual(validateWalOps(ops), { valid: true, truncated: false });
});

test('validateWalOps flags records missing required fields', () => {
    assert.deepEqual(
        validateWalOps([{ operation_id: 'op-a', operation_type: 'set_cell' }]),
        { valid: false, truncated: true },
    );
    assert.deepEqual(
        validateWalOps([{ operation_type: 'set_cell', base_revision: 0 }]),
        { valid: false, truncated: true },
    );
    assert.deepEqual(
        validateWalOps([
            { operation_id: 'op-a', operation_type: 'set_cell', base_revision: 'nope' },
        ]),
        { valid: false, truncated: true },
    );
});

// ── getPendingOps / validate (real ClientWAL against the fake) ────────────

test('getPendingOps includes base_revision 0 ops and sorts ascending', async () => {
    installFakeIDB();
    const wal = new ClientWAL('workbook-1');
    await wal.open();
    await wal.appendOp({
        operation_id: 'op-2', operation_type: 'set_cell', base_revision: 2, sheet_id: 's', cells: [],
    });
    await wal.appendOp({
        operation_id: 'op-0', operation_type: 'set_cell', base_revision: 0, sheet_id: 's', cells: [],
    });
    await wal.appendOp({
        operation_id: 'op-1', operation_type: 'set_cell', base_revision: 1, sheet_id: 's', cells: [],
    });

    const pending = await wal.getPendingOps();
    assert.deepEqual(pending.map((op) => op.operation_id), ['op-0', 'op-1', 'op-2']);
    await wal.close();
});

test('validate keeps a WAL whose queued ops share a base_revision', async () => {
    installFakeIDB();
    const wal = new ClientWAL('workbook-2');
    await wal.open();
    // Two edits queued before the next acknowledgement both carry the same
    // base_revision — this must NOT be treated as corruption.
    await wal.appendOp({
        operation_id: 'op-a', operation_type: 'set_cell', base_revision: 3, sheet_id: 's', cells: [],
    });
    await wal.appendOp({
        operation_id: 'op-b', operation_type: 'set_cell', base_revision: 3, sheet_id: 's', cells: [],
    });

    assert.deepEqual(await wal.validate(), { valid: true });
    const pending = await wal.getPendingOps();
    assert.equal(pending.length, 2, 'shared-revision WAL must not be truncated');
    await wal.close();
});

test('validate truncates a WAL containing a corrupt record', async () => {
    const fake = installFakeIDB();
    const wal = new ClientWAL('workbook-3');
    await wal.open();
    await wal.appendOp({
        operation_id: 'op-ok', operation_type: 'set_cell', base_revision: 1, sheet_id: 's', cells: [],
    });

    // Inject a corrupt record directly (missing operation_id).
    const db = fake.databases.get('plexisum-wal-workbook-3');
    const store = db._stores.get('operations');
    store.records.set('bad-record', {
        operation_id: undefined,
        operation_type: 'set_cell',
        base_revision: 2,
        sheet_id: 's',
        cells: [],
    });

    assert.deepEqual(await wal.validate(), { valid: false, truncated: true });
    const pending = await wal.getPendingOps();
    assert.equal(pending.length, 0, 'corrupt WAL must be cleared');
    await wal.close();
});

test('replay applies ops in base_revision order and clears them', async () => {
    installFakeIDB();
    const wal = new ClientWAL('workbook-4');
    await wal.open();
    await wal.appendOp({
        operation_id: 'op-b', operation_type: 'set_cell', base_revision: 1, sheet_id: 's', cells: [],
    });
    await wal.appendOp({
        operation_id: 'op-a', operation_type: 'set_cell', base_revision: 0, sheet_id: 's', cells: [],
    });

    const applied = [];
    const count = await wal.replay(async (op) => {
        applied.push(op.operation_id);
        return true;
    });
    assert.equal(count, 2);
    assert.deepEqual(applied, ['op-a', 'op-b']);
    assert.deepEqual(await wal.getPendingOps(), []);
    await wal.close();
});

/**
 * SumRealtime.resubscribeAll() edge cases beyond the gateway dedupe tests
 * (websocket-resume-dedupe-resubscribe.dom.test.mjs, which pins that a
 * RESUMED frame reaches the dispatch handler exactly once).
 *
 * These cover the hub itself: which subscriptions are re-pinned on a fresh
 * gateway session, with which base revision, and how failures in one
 * workbook's WAL replay or WS subscribe must not starve the others.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};

// ── in-memory IndexedDB fake (reuses one DB per name across opens, unlike a
// reload, so ops seeded through one ClientWAL are visible to the WAL that
// resubscribeAll() opens later) ─────────────────────────────────────────────

function createFakeIndexedDB() {
    const databases = new Map();
    const fake = { openError: null, databases };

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
            this.records = new Map();
            this.indexes = new Map();
        }

        createIndex(name, keyPath) {
            const index = {
                name,
                keyPath,
                getAll: () => {
                    const request = makeRequest();
                    queueMicrotask(() => {
                        const records = [...this.records.values()];
                        records.sort((a, b) => Number(a[keyPath]) - Number(b[keyPath]));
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
                this.records.set(record[this.keyPath], record);
                request._resolve(record[this.keyPath]);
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
            return { contains: (storeName) => this._stores.has(storeName) };
        }

        createObjectStore(name, options) {
            const store = new FakeStore(name, options.keyPath);
            this._stores.set(name, store);
            return store;
        }

        transaction(storeName) {
            return { objectStore: () => this._stores.get(storeName) };
        }

        close() {}
    }

    fake.open = (name) => {
        const request = makeRequest();
        queueMicrotask(() => {
            if (fake.openError) {
                request._reject(fake.openError);
                return;
            }
            let db = databases.get(name);
            if (!db) {
                db = new FakeDB(name);
                databases.set(name, db);
                if (request.onupgradeneeded) {
                    request.onupgradeneeded({ target: { result: db } });
                }
            }
            request._resolve(db);
        });
        return request;
    };
    fake.IDBKeyRange = {
        lowerBound: (lower, openFlag = false) => ({ lower, lowerOpen: openFlag }),
    };
    return fake;
}

let fakeIDB = null;
function installFakeIDB() {
    fakeIDB = createFakeIndexedDB();
    globalThis.indexedDB = { open: fakeIDB.open };
    globalThis.IDBKeyRange = fakeIDB.IDBKeyRange;
    return fakeIDB;
}

const { SumRealtime } = await import('../../src/js/suite/shared/sum-realtime.js');
const { ClientWAL } = await import('../../src/js/suite/shared/client-wal.js');

// ── WS recorder + subscription bookkeeping ───────────────────────────────────

const trackedIds = new Set();
function track(id) {
    trackedIds.add(String(id));
    return id;
}

function cleanup() {
    window.WebSocketManager = undefined;
    for (const id of trackedIds) SumRealtime.unsubscribe(id);
    trackedIds.clear();
}

function installWsRecorder() {
    const subCalls = [];
    const unsubCalls = [];
    window.WebSocketManager = {
        subscribeSumWorkbook: (workbookId, baseRevision) => {
            subCalls.push({ workbookId: String(workbookId), baseRevision });
        },
        unsubscribeSumWorkbook: (workbookId) => {
            unsubCalls.push(String(workbookId));
        },
    };
    return { subCalls, unsubCalls };
}

async function flushAsync(rounds = 8) {
    for (let i = 0; i < rounds; i += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

// ── tests ────────────────────────────────────────────────────────────────────

test('resubscribeAll with no subscriptions is a no-op and does not throw', async () => {
    installFakeIDB();
    const { subCalls } = installWsRecorder();
    try {
        SumRealtime.resubscribeAll();
        await flushAsync();
        assert.equal(subCalls.length, 0);
    } finally {
        cleanup();
    }
});

test('every active subscription is re-pinned once per call with its own coerced revision', async () => {
    installFakeIDB();
    const { subCalls } = installWsRecorder();
    try {
        SumRealtime.subscribe(track('wb-a'), { baseRevision: 3 });
        SumRealtime.subscribe(track(101), { baseRevision: '7' });
        SumRealtime.subscribe(track('wb-c'), {});
        SumRealtime.subscribe(track('wb-d'), { baseRevision: Number.NaN });
        subCalls.length = 0; // drop the subscribe()-time frames

        SumRealtime.resubscribeAll();
        const byId = Object.fromEntries(subCalls.map((c) => [c.workbookId, c.baseRevision]));
        assert.deepEqual(byId, { 'wb-a': 3, 101: 7, 'wb-c': 0, 'wb-d': 0 });

        // A second reconnect re-pins each subscription again (not deduped by
        // the hub): two RESUMED/READY boundaries mean two frames per workbook.
        SumRealtime.resubscribeAll();
        assert.equal(subCalls.length, 8);
    } finally {
        cleanup();
    }
});

test('unsubscribed workbooks are excluded; nullish subscribe/unsubscribe are inert', async () => {
    installFakeIDB();
    const { subCalls, unsubCalls } = installWsRecorder();
    try {
        SumRealtime.subscribe(null, { baseRevision: 1 });
        SumRealtime.subscribe(undefined, { baseRevision: 1 });
        assert.equal(SumRealtime.has(null), false);
        assert.equal(SumRealtime.has(undefined), false);

        SumRealtime.subscribe(track('wb-gone'), { baseRevision: 9 });
        SumRealtime.subscribe(track('wb-kept'), { baseRevision: 2 });
        SumRealtime.unsubscribe('wb-gone');
        SumRealtime.unsubscribe('wb-gone'); // double unsubscribe stays harmless
        SumRealtime.unsubscribe(null);
        assert.deepEqual(unsubCalls.filter((id) => id === 'null' || id === 'undefined'), []);

        subCalls.length = 0;
        unsubCalls.length = 0;
        SumRealtime.resubscribeAll();
        assert.deepEqual(subCalls.map((c) => c.workbookId), ['wb-kept']);
        assert.equal(SumRealtime.has('wb-gone'), false);
    } finally {
        cleanup();
    }
});

test('re-subscribing the same workbook replaces revision and callbacks, still one frame', async () => {
    installFakeIDB();
    const { subCalls } = installWsRecorder();
    let firstOps = 0;
    let secondOps = 0;
    try {
        SumRealtime.subscribe(track('wb-re'), {
            baseRevision: 1,
            onOp: () => { firstOps += 1; },
        });
        SumRealtime.subscribe(track('wb-re'), {
            baseRevision: 9,
            onOp: () => { secondOps += 1; },
        });
        SumRealtime.handleGatewayOp({ workbook_id: 'wb-re', op: { cells: [] } });
        assert.equal(firstOps, 0, 'replaced callback must not fire');
        assert.equal(secondOps, 1);

        subCalls.length = 0;
        SumRealtime.resubscribeAll();
        assert.deepEqual(subCalls, [{ workbookId: 'wb-re', baseRevision: 9 }]);
    } finally {
        cleanup();
    }
});

test('resubscribeAll tolerates an absent or shapeless WebSocketManager', async () => {
    installFakeIDB();
    try {
        SumRealtime.subscribe(track('wb-noweb'), { baseRevision: 4 });
        for (const manager of [undefined, {}, { subscribeSumWorkbook: 'not-a-function' }]) {
            window.WebSocketManager = manager;
            assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        }
        await flushAsync();
        assert.equal(SumRealtime.has('wb-noweb'), true, 'subscription survives a WS-less resubscribe');
    } finally {
        cleanup();
    }
});

test('a WAL open failure during resubscribe still re-pins the subscription', async () => {
    const fake = installFakeIDB();
    fake.openError = new Error('indexeddb unavailable');
    const { subCalls } = installWsRecorder();
    try {
        SumRealtime.subscribe(track('wb-walfail'), { baseRevision: 6 });
        subCalls.length = 0;
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.deepEqual(subCalls, [{ workbookId: 'wb-walfail', baseRevision: 6 }]);
        await flushAsync(); // the swallowed replay rejection must not surface
    } finally {
        cleanup();
    }
});

test('a throwing subscribeSumWorkbook for one workbook does not starve the rest', async () => {
    installFakeIDB();
    const subCalls = [];
    window.WebSocketManager = {
        subscribeSumWorkbook: (workbookId, baseRevision) => {
            subCalls.push({ workbookId: String(workbookId), baseRevision });
            if (String(workbookId) === 'wb-throw') throw new Error('socket gone mid-fan-out');
        },
        unsubscribeSumWorkbook: () => {},
    };
    try {
        SumRealtime.subscribe(track('wb-throw'), { baseRevision: 1 });
        SumRealtime.subscribe(track('wb-ok'), { baseRevision: 2 });
        subCalls.length = 0;
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.deepEqual(
            subCalls.map((c) => c.workbookId),
            ['wb-throw', 'wb-ok'],
            'workbooks after the throwing one must still be re-pinned',
        );
    } finally {
        cleanup();
    }
});

test('prototype-shaped workbook ids resubscribe as own subscriptions only', async () => {
    installFakeIDB();
    const { subCalls } = installWsRecorder();
    try {
        SumRealtime.subscribe(track('__proto__'), { baseRevision: 4 });
        SumRealtime.subscribe(track('constructor'), { baseRevision: 5 });
        subCalls.length = 0;
        SumRealtime.resubscribeAll();
        const byId = Object.fromEntries(subCalls.map((c) => [c.workbookId, c.baseRevision]));
        assert.deepEqual(byId, { ['__proto__']: 4, constructor: 5 });
        assert.equal(SumRealtime.has('toString'), false);
        assert.equal({}.polluted, undefined);
    } finally {
        cleanup();
    }
});

test('an empty WAL replay returns the coerced initial revision unchanged', async () => {
    installFakeIDB();
    try {
        assert.equal(await SumRealtime.replayWorkbookWal('wb-empty', 12), 12);
        assert.equal(await SumRealtime.replayWorkbookWal('wb-empty', '12'), 12);
        assert.equal(await SumRealtime.replayWorkbookWal('wb-empty', Number.NaN), 0);
        assert.equal(await SumRealtime.replayWorkbookWal('wb-empty'), 0);
    } finally {
        cleanup();
    }
});

test('a corrupt WAL is truncated by the resubscribe replay without moving the revision', async () => {
    const fake = installFakeIDB();
    const { subCalls } = installWsRecorder();
    try {
        const wal = new ClientWAL('wb-corrupt');
        await wal.open();
        const db = fake.databases.get('plexisum-wal-wb-corrupt');
        db._stores.get('operations').records.set('bad-record', {
            operation_type: 'set_cell',
            base_revision: 2,
            cells: [],
        });
        await wal.close();

        assert.equal(await SumRealtime.replayWorkbookWal('wb-corrupt', 5), 5);
        const check = new ClientWAL('wb-corrupt');
        await check.open();
        assert.deepEqual(await check.getPendingOps(), [], 'corrupt WAL must be cleared');
        await check.close();

        SumRealtime.subscribe(track('wb-corrupt'), { baseRevision: 5 });
        subCalls.length = 0;
        SumRealtime.resubscribeAll();
        await flushAsync();
        assert.deepEqual(subCalls, [{ workbookId: 'wb-corrupt', baseRevision: 5 }]);
    } finally {
        cleanup();
    }
});

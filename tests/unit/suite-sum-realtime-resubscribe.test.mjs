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

function captureWarns() {
    const warns = [];
    const original = console.warn;
    console.warn = (...args) => { warns.push(args); };
    return { warns, restore: () => { console.warn = original; } };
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

test('subscribe() does not throw when subscribeSumWorkbook throws and still registers the subscription', async () => {
    installFakeIDB();
    const boom = new Error('socket gone on mount');
    const subCalls = [];
    window.WebSocketManager = {
        subscribeSumWorkbook: (workbookId, baseRevision) => {
            subCalls.push({ workbookId: String(workbookId), baseRevision });
            throw boom;
        },
        unsubscribeSumWorkbook: () => {},
    };
    const { warns, restore } = captureWarns();
    let ops = 0;
    let syncs = 0;
    try {
        assert.doesNotThrow(() => SumRealtime.subscribe(track('wb-sub-throw'), {
            baseRevision: 11,
            onOp: () => { ops += 1; },
            onSync: () => { syncs += 1; },
        }));
        assert.equal(SumRealtime.has('wb-sub-throw'), true, 'registration must survive a throwing WS send');
        assert.deepEqual(subCalls, [{ workbookId: 'wb-sub-throw', baseRevision: 11 }]);
        assert.equal(warns.length, 1);
        assert.equal(warns[0][0], '[SumRealtime] subscribeSumWorkbook failed:');
        assert.equal(warns[0][1], boom);
        SumRealtime.handleGatewayOp({ workbook_id: 'wb-sub-throw' });
        SumRealtime.handleGatewaySync({ workbook_id: 'wb-sub-throw' });
        assert.equal(ops, 1);
        assert.equal(syncs, 1);
    } finally {
        restore();
        cleanup();
    }
});

test('a throwing subscribe() send for one workbook does not prevent later subscribes', async () => {
    installFakeIDB();
    const subCalls = [];
    window.WebSocketManager = {
        subscribeSumWorkbook: (workbookId, baseRevision) => {
            subCalls.push({ workbookId: String(workbookId), baseRevision });
            if (String(workbookId) === 'wb-mid-throw') throw new Error('mid mount failure');
        },
        unsubscribeSumWorkbook: () => {},
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => SumRealtime.subscribe(track('wb-first'), { baseRevision: 1 }));
        assert.doesNotThrow(() => SumRealtime.subscribe(track('wb-mid-throw'), { baseRevision: 2 }));
        assert.doesNotThrow(() => SumRealtime.subscribe(track('wb-last'), { baseRevision: 3 }));
        assert.deepEqual(
            subCalls.map((c) => c.workbookId),
            ['wb-first', 'wb-mid-throw', 'wb-last'],
            'workbooks after the throwing subscribe must still be attempted',
        );
        assert.equal(SumRealtime.has('wb-first'), true);
        assert.equal(SumRealtime.has('wb-mid-throw'), true);
        assert.equal(SumRealtime.has('wb-last'), true);
        assert.equal(warns.length, 1);
        assert.equal(warns[0][1].message, 'mid mount failure');
    } finally {
        restore();
        cleanup();
    }
});

test('subscribe() tolerates non-Error throws from subscribeSumWorkbook', async () => {
    installFakeIDB();
    const thrownById = new Map([
        ['wb-throw-string', 'socket closed'],
        ['wb-throw-object', { code: 'EPIPE' }],
        ['wb-throw-null', null],
        ['wb-throw-number', 42],
    ]);
    const subCalls = [];
    window.WebSocketManager = {
        subscribeSumWorkbook: (workbookId) => {
            subCalls.push(String(workbookId));
            throw thrownById.get(String(workbookId));
        },
        unsubscribeSumWorkbook: () => {},
    };
    const { warns, restore } = captureWarns();
    try {
        for (const id of thrownById.keys()) {
            assert.doesNotThrow(() => SumRealtime.subscribe(track(id), { baseRevision: 5 }));
            assert.equal(SumRealtime.has(id), true);
        }
        assert.deepEqual(subCalls, [...thrownById.keys()]);
        assert.equal(warns.length, thrownById.size);
        let index = 0;
        for (const thrown of thrownById.values()) {
            assert.equal(warns[index][0], '[SumRealtime] subscribeSumWorkbook failed:');
            assert.equal(warns[index][1], thrown);
            index += 1;
        }
    } finally {
        restore();
        cleanup();
    }
});

test('resubscribeAll isolates middle and total subscribe failures and recovers on the next fan-out', async () => {
    installFakeIDB();
    const { subCalls } = installWsRecorder();
    const { warns, restore } = captureWarns();
    const ids = ['wb-r-a', 'wb-r-b', 'wb-r-c'];
    try {
        SumRealtime.subscribe(track(ids[0]), { baseRevision: 1 });
        SumRealtime.subscribe(track(ids[1]), { baseRevision: 2 });
        SumRealtime.subscribe(track(ids[2]), { baseRevision: 3 });

        // Middle workbook throws: the fan-out must still attempt the last one.
        const middleCalls = [];
        window.WebSocketManager = {
            subscribeSumWorkbook: (workbookId) => {
                middleCalls.push(String(workbookId));
                if (String(workbookId) === 'wb-r-b') throw new Error('middle fan-out failure');
            },
            unsubscribeSumWorkbook: () => {},
        };
        warns.length = 0;
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.deepEqual(middleCalls, ids);
        assert.equal(warns.length, 1);
        assert.equal(warns[0][1].message, 'middle fan-out failure');

        // Every workbook throws: all are still attempted once and kept.
        const allCalls = [];
        window.WebSocketManager = {
            subscribeSumWorkbook: (workbookId) => {
                allCalls.push(String(workbookId));
                throw 'fan-out down';
            },
            unsubscribeSumWorkbook: () => {},
        };
        warns.length = 0;
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.deepEqual(allCalls, ids);
        assert.equal(warns.length, 3);
        assert.equal(warns[2][1], 'fan-out down');
        for (const id of ids) assert.equal(SumRealtime.has(id), true);

        // A later healthy gateway session re-pins every surviving subscription.
        subCalls.length = 0;
        window.WebSocketManager = {
            subscribeSumWorkbook: (workbookId, baseRevision) => {
                subCalls.push({ workbookId: String(workbookId), baseRevision });
            },
            unsubscribeSumWorkbook: () => {},
        };
        warns.length = 0;
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.deepEqual(subCalls, [
            { workbookId: 'wb-r-a', baseRevision: 1 },
            { workbookId: 'wb-r-b', baseRevision: 2 },
            { workbookId: 'wb-r-c', baseRevision: 3 },
        ]);
        assert.equal(warns.length, 0);
    } finally {
        restore();
        cleanup();
    }
});

test('subscribe()/resubscribeAll() tolerate a throwing subscribeSumWorkbook accessor', async () => {
    installFakeIDB();
    const boom = new Error('accessor boom');
    window.WebSocketManager = {};
    Object.defineProperty(window.WebSocketManager, 'subscribeSumWorkbook', {
        configurable: true,
        get() { throw boom; },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => SumRealtime.subscribe(track('wb-getter-throw'), { baseRevision: 7 }));
        assert.equal(SumRealtime.has('wb-getter-throw'), true);
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.equal(SumRealtime.has('wb-getter-throw'), true);
        assert.equal(warns.length, 2);
        assert.equal(warns[0][1], boom);
        assert.equal(warns[1][1], boom);
    } finally {
        restore();
        delete window.WebSocketManager.subscribeSumWorkbook;
        cleanup();
    }
});

test('subscribe()/resubscribeAll() tolerate a throwing WebSocketManager accessor', async () => {
    installFakeIDB();
    const boom = new Error('manager accessor boom');
    Object.defineProperty(window, 'WebSocketManager', {
        configurable: true,
        get() { throw boom; },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => SumRealtime.subscribe(track('wb-mgr-getter-throw'), { baseRevision: 8 }));
        assert.equal(SumRealtime.has('wb-mgr-getter-throw'), true);
        assert.doesNotThrow(() => SumRealtime.resubscribeAll());
        assert.equal(SumRealtime.has('wb-mgr-getter-throw'), true);
        assert.equal(warns.length, 2);
        assert.equal(warns[0][1], boom);
        assert.equal(warns[1][1], boom);
        await flushAsync();
    } finally {
        restore();
        delete window.WebSocketManager;
        cleanup();
    }
});

test('unsubscribe() does not throw and still removes the subscription when unsubscribeSumWorkbook throws', async () => {
    installFakeIDB();
    const { subCalls } = installWsRecorder();
    try {
        SumRealtime.subscribe(track('wb-unsub-throw'), { baseRevision: 4 });
        const boom = new Error('unsubscribe send failed');
        window.WebSocketManager = {
            subscribeSumWorkbook: (workbookId, baseRevision) => {
                subCalls.push({ workbookId: String(workbookId), baseRevision });
            },
            unsubscribeSumWorkbook: () => { throw boom; },
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => SumRealtime.unsubscribe('wb-unsub-throw'));
            assert.equal(SumRealtime.has('wb-unsub-throw'), false, 'a throwing WS send must not leak the subscription');
            assert.equal(warns.length, 1);
            assert.equal(warns[0][0], '[SumRealtime] unsubscribeSumWorkbook failed:');
            assert.equal(warns[0][1], boom);
        } finally {
            restore();
        }

        subCalls.length = 0;
        window.WebSocketManager = {
            subscribeSumWorkbook: (workbookId, baseRevision) => {
                subCalls.push({ workbookId: String(workbookId), baseRevision });
            },
            unsubscribeSumWorkbook: () => {},
        };
        SumRealtime.resubscribeAll();
        assert.deepEqual(subCalls, [], 'removed workbook must not be re-pinned after a throwing unsubscribe');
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

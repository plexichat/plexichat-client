import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import {
    CACHE_LIMITS,
    clearCachedWorkbooks,
    getCachedWorkbook,
    listCachedWorkbooks,
    putCachedWorkbook,
    removeCachedWorkbook,
} from '../../src/js/suite/apps/plexisum/local-cache.js';

function bytes(...values) {
    return new Uint8Array(values);
}

beforeEach(async () => {
    // The cache uses a fixed database name, so reset it between tests.
    await clearCachedWorkbooks();
});

test('putCachedWorkbook stores bytes and getCachedWorkbook returns them', async () => {
    const ok = await putCachedWorkbook('wb-1', 3, 'Budget', bytes(1, 2, 3, 4));
    assert.equal(ok, true);

    const cached = await getCachedWorkbook('wb-1');
    assert.ok(cached, 'cached workbook is present');
    assert.equal(cached.id, 'wb-1');
    assert.equal(cached.revision, 3);
    assert.equal(cached.title, 'Budget');
    assert.ok(cached.bytes instanceof Uint8Array);
    assert.deepEqual(Array.from(cached.bytes), [1, 2, 3, 4]);
    assert.ok(cached.updated_at > 0);
});

test('putCachedWorkbook never regresses to an older revision', async () => {
    await putCachedWorkbook('wb-1', 10, 'v10', bytes(1));
    const rejected = await putCachedWorkbook('wb-1', 9, 'v9', bytes(2));
    assert.equal(rejected, false, 'older revision must not overwrite');

    const cached = await getCachedWorkbook('wb-1');
    assert.equal(cached.revision, 10);
    assert.equal(cached.title, 'v10');
    assert.deepEqual(Array.from(cached.bytes), [1]);
});

test('putCachedWorkbook overwrites an equal or newer revision', async () => {
    await putCachedWorkbook('wb-1', 5, 'v5', bytes(1));
    assert.equal(await putCachedWorkbook('wb-1', 5, 'v5b', bytes(2)), true);
    assert.equal((await getCachedWorkbook('wb-1')).title, 'v5b');

    assert.equal(await putCachedWorkbook('wb-1', 6, 'v6', bytes(3)), true);
    const cached = await getCachedWorkbook('wb-1');
    assert.equal(cached.revision, 6);
    assert.deepEqual(Array.from(cached.bytes), [3]);
});

test('getCachedWorkbook returns null for a missing id', async () => {
    assert.equal(await getCachedWorkbook('missing'), null);
});

test('listCachedWorkbooks returns metadata sorted by recency, without bytes', async () => {
    await putCachedWorkbook('a', 1, 'A', bytes(1));
    // Force a distinct updated_at so the sort order is deterministic.
    await new Promise((resolve) => { setTimeout(resolve, 2); });
    await putCachedWorkbook('b', 2, 'B', bytes(2));

    const list = await listCachedWorkbooks();
    assert.equal(list.length, 2);
    assert.equal(list[0].id, 'b', 'most recently updated is first');
    assert.equal(list[1].id, 'a');
    assert.ok(!('bytes' in list[0]), 'list omits the heavy byte payload');
    assert.equal(list[0].revision, 2);
});

test('removeCachedWorkbook deletes a single entry', async () => {
    await putCachedWorkbook('a', 1, 'A', bytes(1));
    await putCachedWorkbook('b', 1, 'B', bytes(2));

    await removeCachedWorkbook('a');
    assert.equal(await getCachedWorkbook('a'), null);
    assert.ok(await getCachedWorkbook('b'), 'other entries survive');
});

test('clearCachedWorkbooks removes every entry', async () => {
    await putCachedWorkbook('a', 1, 'A', bytes(1));
    await putCachedWorkbook('b', 1, 'B', bytes(2));
    await clearCachedWorkbooks();
    assert.deepEqual(await listCachedWorkbooks(), []);
});

test('cache evicts the oldest workbooks beyond the count budget', async () => {
    const original = CACHE_LIMITS.count;
    CACHE_LIMITS.count = 3;
    try {
        await putCachedWorkbook('a', 1, 'A', bytes(1));
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        await putCachedWorkbook('b', 1, 'B', bytes(2));
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        await putCachedWorkbook('c', 1, 'C', bytes(3));
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        // Exceeding the budget evicts the oldest (a), never the new write.
        await putCachedWorkbook('d', 1, 'D', bytes(4));

        const list = await listCachedWorkbooks();
        assert.deepEqual(list.map((row) => row.id).sort(), ['b', 'c', 'd']);
        assert.equal(await getCachedWorkbook('a'), null);
        assert.ok(await getCachedWorkbook('d'), 'the just-written workbook survives');
    } finally {
        CACHE_LIMITS.count = original;
    }
});

test('cache evicts oldest entries beyond the total-bytes budget', async () => {
    const original = CACHE_LIMITS.totalBytes;
    CACHE_LIMITS.totalBytes = 6;
    try {
        await putCachedWorkbook('a', 1, 'A', bytes(1, 1, 1, 1)); // 4 bytes
        await new Promise((resolve) => { setTimeout(resolve, 2); });
        await putCachedWorkbook('b', 1, 'B', bytes(2, 2, 2, 2)); // 4 bytes (8 total > 6)

        // Oldest (a) is evicted so the total fits the 6-byte budget.
        assert.equal(await getCachedWorkbook('a'), null);
        assert.ok(await getCachedWorkbook('b'));
    } finally {
        CACHE_LIMITS.totalBytes = original;
    }
});

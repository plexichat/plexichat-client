// Cached API responses are large nested snapshots. Deep-cloning them on every
// read was O(total nested bytes) and dominated cache-hit cost. Reads now use
// structural sharing: a fresh top-level container, shared nested records, and
// copy-on-write immutable helpers for updates.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;

const cache = await import('../../src/js/api/cache.js');
const imm = await import('../../src/js/api/immutable.js');

test('cache reads share nested snapshots instead of deep-cloning them', () => {
    const nested = { rows: Array.from({ length: 20000 }, (_, i) => ({ id: i, text: 'x'.repeat(20) })) };
    cache._setCache('GET:/big', nested, 60000);
    cache.cancelScheduledPersistentSave();
    const deepBefore = cache.getCloneStats().deep;

    const a = cache._getCached('GET:/big');
    const b = cache._getCached('GET:/big');

    assert.notEqual(a, nested, 'top level is detached from the caller input');
    assert.notEqual(a, b, 'each read gets its own top-level container');
    assert.equal(a.rows, nested.rows, 'nested snapshot is shared, not copied');
    assert.equal(a.rows, b.rows, 'nested snapshot is shared across reads');
    assert.equal(cache.getCloneStats().deep, deepBefore, 'normal reads never deep-clone');
});

test('deepClone opt-in still fully detaches nested data', () => {
    const nested = { rows: [{ id: 1 }] };
    cache._setCache('GET:/deep', nested, 60000);
    cache.cancelScheduledPersistentSave();
    const deepBefore = cache.getCloneStats().deep;

    const a = cache._getCached('GET:/deep', { deepClone: true });
    assert.notEqual(a.rows, nested.rows, 'nested data is detached on request');
    assert.equal(cache.getCloneStats().deep, deepBefore + 1);
});

test('immutable updates share untouched branches and leave the original intact', () => {
    const state = { a: { x: 1 }, b: { y: 2 }, list: [1, 2, 3] };
    const next = imm.immutableUpdatePath(state, ['a', 'x'], 9);
    assert.notEqual(next, state);
    assert.equal(next.b, state.b, 'untouched branch shared');
    assert.equal(next.list, state.list, 'untouched branch shared');
    assert.equal(next.a.x, 9);
    assert.equal(state.a.x, 1, 'original unchanged');

    const set = imm.immutableSet(state, 'z', 3);
    assert.equal(set.a, state.a);
    assert.equal(state.z, undefined);
    assert.equal(imm.immutableSet(state, 'a', state.a), state, 'no-op returns same reference');
});

test('structural sharing is materially cheaper than a deep clone at scale', (t) => {
    const rows = Array.from({ length: 50000 }, (_, i) => ({ id: i, text: 'payload-' + i }));
    const snapshot = { rows };
    let h = process.hrtime.bigint();
    for (let i = 0; i < 20; i++) imm.shallowClone(snapshot);
    const shallowMs = Number(process.hrtime.bigint() - h) / 1e6;
    h = process.hrtime.bigint();
    for (let i = 0; i < 20; i++) JSON.parse(JSON.stringify(snapshot));
    const deepMs = Number(process.hrtime.bigint() - h) / 1e6;
    t.diagnostic(`shallow ${shallowMs.toFixed(1)}ms vs deep ${deepMs.toFixed(1)}ms`);
    assert.ok(shallowMs < deepMs / 2,
        `structural sharing (${shallowMs.toFixed(1)}ms) should be far cheaper than deep clone (${deepMs.toFixed(1)}ms)`);
});

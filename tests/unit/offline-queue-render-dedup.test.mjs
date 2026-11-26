// Perf regression: the offline-queue strip was rebuilt from scratch on every
// refresh() call, including the 15s poll tick and connection transitions that
// leave the pending queue unchanged. The rows are a pure function of the
// pending entries' visible fields, so a duplicate refresh must mount nothing.
// This test counts row appends as scalars only; it never deep-diffs DOM
// objects (happy-dom deep-diff OOMs in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { OperationQueue, renderOfflineQueue } = await import(
    '../../src/js/suite/apps/plexisum/workspace/realtime.js'
);

function harness() {
    const queue = new OperationQueue({ now: () => 0 });
    queue.enqueue({ id: 'op-1', type: 'set_cell', payload: { n: 1 } });
    queue.markFailed('op-1', new Error('socket closed'));
    queue.enqueue({ id: 'op-2', type: 'sum_op', payload: { n: 2 } });
    const panel = renderOfflineQueue({
        queue, onRetryOne() {}, onRetryAll() {}, onReconnect() {},
    });
    const list = panel.querySelector('.poff-list');
    const baseline = list.querySelectorAll('.poff-item').length;
    let appends = 0;
    const realAppend = list.appendChild.bind(list);
    list.appendChild = (node) => { appends += 1; return realAppend(node); };
    return { queue, panel, list, baseline, get appends() { return appends; } };
}

test('an unchanged pending queue does not rebuild the offline strip', () => {
    const h = harness();
    assert.equal(h.baseline, 2, 'baseline mounts one row per pending op');
    h.panel.refresh();                      // poll tick, queue unchanged
    h.panel.setConnection('reconnecting');  // connection change, queue unchanged
    h.panel.setConnection('online');
    assert.equal(h.appends, 0, 'identical queue must not append any row');
    assert.equal(h.list.querySelectorAll('.poff-item').length, 2, 'row count unchanged');
});

test('a real queue change rebuilds the strip exactly once', () => {
    const h = harness();
    h.queue.markDone('op-2');               // leaves the pending set
    h.panel.refresh();
    assert.equal(h.appends, 1, 'one row rebuilt for the shorter pending set');
    h.queue.markFailed('op-1', new Error('different socket error'));
    h.panel.refresh();
    assert.equal(h.appends, 2, 'a visible field change rebuilds the remaining row');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    h.list.innerHTML = '';
    h.panel.refresh();
    assert.equal(h.appends, 2, 'a cleared strip cannot reuse the memoized key');
});

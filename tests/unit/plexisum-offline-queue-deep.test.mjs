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
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ items: [] }),
});

const { OperationQueue, backoffDelay, isOffline, renderOfflineQueue } = await import(
    '../../src/js/suite/apps/plexisum/workspace/realtime.js'
);

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('backoffDelay grows exponentially and is capped', () => {
    assert.equal(backoffDelay(0), 1000);
    assert.equal(backoffDelay(1), 2000);
    assert.equal(backoffDelay(2), 4000);
    assert.equal(backoffDelay(12), 30000);
});

test('OperationQueue enqueues, bounds and exposes pending entries', () => {
    const queue = new OperationQueue({ maxSize: 2, now: () => 100, id: () => 'x' });
    queue.enqueue({ type: 'set_cell', payload: { n: 1 } });
    queue.enqueue({ type: 'set_cell', payload: { n: 2 } });
    queue.enqueue({ type: 'set_cell', payload: { n: 3 } });
    assert.equal(queue.size, 2, 'oldest entry evicted at the bound');
    assert.deepEqual(queue.list().map((e) => e.payload.n), [2, 3]);
    assert.equal(queue.pendingCount, 2);
    assert.equal(queue.get('x').status, 'queued');
});

test('OperationQueue retry runs the handler once per eligible entry and marks results', async () => {
    let now = 1000;
    const queue = new OperationQueue({ now: () => now });
    queue.enqueue({ id: 'a', type: 'set_cell', payload: 1 });
    queue.enqueue({ id: 'b', type: 'set_cell', payload: 2 });
    queue.markFailed('a', new Error('socket closed'));
    // 'a' now has a future nextAttemptAt and must be skipped until the clock advances.
    const first = await queue.retry(async (entry) => entry.payload);
    assert.deepEqual(first.succeeded, ['b']);
    assert.equal(queue.get('a').status, 'failed');
    assert.equal(queue.get('b').status, 'done');

    now += backoffDelay(1) + 1;
    const second = await queue.retry(async () => {});
    assert.deepEqual(second.succeeded, ['a']);
    assert.equal(queue.pendingCount, 0);
    assert.equal(queue.pruneDone(), 2);
    assert.equal(queue.size, 0);
});

test('OperationQueue retries failures with per-entry backoff and records errors', async () => {
    const queue = new OperationQueue({ now: () => 500 });
    queue.enqueue({ id: 'flaky', type: 'sum_op' });
    let calls = 0;
    const handler = async () => {
        calls += 1;
        if (calls < 3) throw new Error('temporary');
        return true;
    };
    const first = await queue.retry(handler);
    assert.deepEqual(first.failed, ['flaky']);
    assert.equal(queue.get('flaky').attempts, 1);
    assert.match(queue.get('flaky').lastError, /temporary/);
    assert.equal(queue.get('flaky').nextAttemptAt, 500 + 2000);
});

test('OperationQueue round-trips through JSON and ignores corrupt snapshots', () => {
    const queue = new OperationQueue({ now: () => 10 });
    queue.enqueue({ id: 'persisted', type: 'set_cell', payload: { row: 1 } });
    const restored = OperationQueue.fromJSON(queue.toJSON());
    assert.equal(restored.get('persisted').payload.row, 1);
    assert.equal(OperationQueue.fromJSON('not json').size, 0);
});

test('isOffline checks navigator.onLine and the WebSocket manager', () => {
    const manager = { isConnected: () => false };
    assert.equal(isOffline({ WebSocketManager: manager }), true);
    manager.isConnected = () => true;
    assert.equal(isOffline({ WebSocketManager: manager }), false);
    assert.equal(isOffline({}), false);
});

test('renderOfflineQueue lists queued operations and surfaces retry/reconnect controls', () => {
    const queue = new OperationQueue({ now: () => 0 });
    queue.enqueue({ id: 'op-1', type: 'set_cell', payload: {} });
    queue.markFailed('op-1', new Error('socket closed'));
    const calls = [];
    const panel = renderOfflineQueue({
        queue,
        onRetryOne: (id) => calls.push(`one:${id}`),
        onRetryAll: () => calls.push('all'),
        onReconnect: () => calls.push('reconnect'),
    });
    assert.equal(panel.getAttribute('role'), 'status');
    assert.match(panel.querySelector('.poff-status').textContent, /Offline/);
    assert.match(panel.querySelector('.poff-count').textContent, /1 operation queued/);
    const item = panel.querySelector('.poff-item');
    assert.ok(item.classList.contains('is-failed'));
    assert.match(item.querySelector('.poff-detail').textContent, /socket closed/);
    click(item.querySelector('.poff-retry-one'));
    click(panel.querySelector('.poff-retry-all'));
    click(panel.querySelector('.poff-reconnect'));
    assert.deepEqual(calls, ['one:op-1', 'all', 'reconnect']);

    // Reconnection flow updates the visible status, then the list empties.
    panel.setConnection('reconnecting');
    assert.match(panel.querySelector('.poff-status').textContent, /Reconnecting/);
    panel.setConnection('online');
    assert.match(panel.querySelector('.poff-status').textContent, /Connected/);
    queue.markDone('op-1');
    panel.refresh();
    assert.equal(panel.querySelectorAll('.poff-item').length, 0);
    assert.equal(panel.querySelector('.poff-retry-all').disabled, true);
});

test('renderOfflineQueue dismiss hides the panel and calls onDismiss', () => {
    const panel = renderOfflineQueue({ queue: new OperationQueue(), onDismiss: () => {} });
    document.body.appendChild(panel);
    click(panel.querySelector('.poff-dismiss'));
    assert.equal(document.querySelector('.plexisum-offline-panel'), null);
});

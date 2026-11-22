// A burst of high-frequency gateway dispatches used to be applied one frame at
// a time: N synchronous state mutations and N subscriber notifications in a
// single task. Inbound events are coalesced into a bounded queue and drained
// inside one state batch, so a burst notifies subscribers once while every
// handler still runs in FIFO order.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/state.js');
const StateBatching = window.StateBatching;
await import('../../src/js/websocket.js');
const mgr = window.WebSocketManager;
const OP = window.WS_OPCODES;

function recordedDispatch() {
    const calls = [];
    mgr.handleDispatch = (eventType, data) => calls.push({ eventType, data });
    return calls;
}

function reset() {
    mgr.resetEventQueue();
    mgr.lastSequence = null;
    mgr.lastAppliedSequence = null;
    StateBatching.resetStateBatchStats();
}

test('a burst is queued, then flushed once per microtask inside a single state batch', async () => {
    reset();
    let notifications = 0;
    let scopesSeen = null;
    const off = StateBatching.onStateBatch((scopes) => {
        notifications += 1;
        scopesSeen = scopes;
    });
    const calls = recordedDispatch();

    for (let i = 0; i < 50; i++) {
        mgr.handleMessage({
            op: OP.DISPATCH,
            t: 'PRESENCE_UPDATE',
            s: i + 1,
            d: { user_id: 'u' + i, guild_id: 'g1' },
        });
    }

    assert.equal(calls.length, 0, 'batchable frames must not dispatch synchronously');
    assert.equal(mgr.getEventQueueStats().pending, 50);

    await Promise.resolve();

    assert.equal(calls.length, 50, 'every handler still runs');
    assert.equal(notifications, 1, 'the whole burst coalesces into one notification');
    assert.deepEqual(scopesSeen, ['guild:g1'], 'same-guild events collapse to one dirty scope');
    assert.equal(StateBatching.getStateBatchStats().batches, 1);
    off();
});

test('the queue is bounded: oldest events are evicted and drops are counted', () => {
    const oldCap = mgr.MAX_EVENT_QUEUE;
    mgr.MAX_EVENT_QUEUE = 8;
    reset();
    recordedDispatch();
    try {
        for (let i = 0; i < 20; i++) mgr.enqueueDispatch('TYPING_START', { channel_id: 'c1', i });
        const stats = mgr.getEventQueueStats();
        assert.equal(stats.pending, 8, 'queue never exceeds its cap');
        assert.equal(stats.dropped, 12, 'every eviction is accounted for');
        assert.deepEqual(
            mgr.eventQueue.map((e) => e.data.i),
            [12, 13, 14, 15, 16, 17, 18, 19],
            'newest events win; oldest are evicted first',
        );
    } finally {
        mgr.MAX_EVENT_QUEUE = oldCap;
        mgr.resetEventQueue();
    }
});

test('FIFO order is preserved and ordering-sensitive events stay synchronous', async () => {
    reset();
    const calls = recordedDispatch();

    mgr.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 1, d: { id: 'm1' } });
    assert.equal(calls.length, 1, 'MESSAGE_CREATE is not batchable - it dispatches inline');
    mgr.handleMessage({ op: OP.DISPATCH, t: 'PRESENCE_UPDATE', s: 2, d: { user_id: 'a' } });
    mgr.handleMessage({ op: OP.DISPATCH, t: 'PRESENCE_UPDATE', s: 3, d: { user_id: 'b' } });
    await Promise.resolve();

    assert.deepEqual(calls.map((c) => c.eventType), [
        'MESSAGE_CREATE', 'PRESENCE_UPDATE', 'PRESENCE_UPDATE',
    ]);
    assert.deepEqual(calls.slice(1).map((c) => c.data.user_id), ['a', 'b'],
        'queued events apply in arrival order after the synchronous one');
});
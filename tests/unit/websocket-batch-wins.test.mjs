// Remaining gateway throughput wins: more idempotent event types share the
// bounded batch, replayed notification creates are dropped by a bounded set,
// and a presence burst patches dots once instead of once per frame.
// All assertions are call-count based — no timing measurements.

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

function reset() {
    mgr.resetEventQueue();
    mgr.resetNotificationDedup();
    mgr.lastSequence = null;
    mgr.lastAppliedSequence = null;
    StateBatching.resetStateBatchStats();
}

test('additional idempotent event types queue and collapse into one batch', async () => {
    reset();
    const types = [
        'MESSAGE_UPDATE', 'MESSAGE_REACTION_REMOVE_ALL',
        'MESSAGE_BOOKMARK_ADD', 'MESSAGE_BOOKMARK_REMOVE',
        'NOTIFICATION_CREATE', 'NOTIFICATION_UPDATE',
    ];
    for (const type of types) {
        assert.equal(mgr.BATCHABLE_EVENTS.has(type), true, `${type} is batchable`);
    }

    const calls = [];
    mgr.handleDispatch = (type) => calls.push(type);
    let notifications = 0;
    const off = StateBatching.onStateBatch(() => { notifications += 1; });
    let seq = 1;
    for (const type of types) {
        mgr.handleMessage({
            op: OP.DISPATCH, t: type, s: seq++,
            d: { channel_id: 'c1', guild_id: 'g1', id: 'event-' + type },
        });
    }

    assert.equal(calls.length, 0, 'none of the new types dispatch synchronously');
    assert.equal(mgr.getEventQueueStats().pending, types.length);

    await Promise.resolve();

    assert.equal(calls.length, types.length, 'every handler still runs');
    assert.deepEqual(calls, types, 'FIFO order is preserved');
    assert.equal(notifications, 1, 'the whole burst produces one state batch');
    assert.equal(StateBatching.getStateBatchStats().batches, 1);
    off();
});

test('replayed notification creates are dropped once per id before dispatch', async () => {
    reset();
    const calls = [];
    mgr.handleDispatch = (type, data) => {
        if (type === 'NOTIFICATION_CREATE') calls.push(data && data.id);
    };
    const send = (s, id) => mgr.handleMessage({
        op: OP.DISPATCH, t: 'NOTIFICATION_CREATE', s, d: { id },
    });

    send(1, 'n1');
    send(2, 'n1');
    send(3, 'n2');
    send(4, 'n2');
    send(5, 'n1');
    assert.equal(mgr.getEventQueueStats().pending, 2, 'only two frames were queued');

    await Promise.resolve();
    assert.deepEqual(calls, ['n1', 'n2'], 'each id is applied only on first sight');
    assert.equal(mgr.getNotificationDedupStats().dropped, 3, 'every replay is counted');

    // A fresh session restarts notification ids; the seen-set must reset.
    mgr.handleMessage({ op: OP.DISPATCH, t: 'READY', s: 6, d: { session_id: 's2' } });
    assert.equal(mgr.getNotificationDedupStats().seen, 0);
    send(7, 'n1');
    await Promise.resolve();
    assert.deepEqual(calls, ['n1', 'n2', 'n1'], 'new session can reuse an old id');
});

test('the notification seen-set is bounded FIFO', () => {
    reset();
    const oldCap = mgr.MAX_SEEN_NOTIFICATIONS;
    mgr.MAX_SEEN_NOTIFICATIONS = 4;
    try {
        for (let i = 0; i < 10; i += 1) {
            assert.equal(mgr.isDuplicateNotification('id-' + i), false);
        }
        assert.equal(mgr.getNotificationDedupStats().seen, 4, 'never grows past the cap');
        assert.equal(mgr.isDuplicateNotification('id-9'), true, 'newest id is remembered');
        assert.equal(mgr.isDuplicateNotification('id-0'), false, 'oldest id was evicted');
        assert.equal(mgr.getNotificationDedupStats().dropped, 1);
    } finally {
        mgr.MAX_SEEN_NOTIFICATIONS = oldCap;
        mgr.resetNotificationDedup();
    }
});

test('a presence burst patches dots once for all authors, rebuilding no rows', async () => {
    reset();
    const calls = [];
    mgr.handleDispatch = (type, data) => calls.push({ type, data });
    let refreshCalls = 0;
    let refreshIds = null;
    let invalidateCalls = 0;
    window.MessageState = {
        invalidatePresenceMemo: () => { invalidateCalls += 1; },
        refreshMessagePresences: (ids) => {
            refreshCalls += 1;
            refreshIds = [...ids].sort();
        },
    };
    try {
        for (let i = 0; i < 60; i += 1) {
            mgr.handleMessage({
                op: OP.DISPATCH, t: 'PRESENCE_UPDATE', s: i + 1,
                d: { user_id: 'u' + (i % 5), status: i === 59 ? 'online' : 'offline' },
            });
        }
        assert.equal(refreshCalls, 0, 'nothing patches until the burst drains');
        await Promise.resolve();

        assert.equal(refreshCalls, 1, 'one dot pass for the whole 60-frame burst');
        assert.deepEqual(refreshIds, ['u0', 'u1', 'u2', 'u3', 'u4'], 'distinct authors only');
        assert.equal(calls.length, 60, 'every presence handler still ran');
        assert.equal(invalidateCalls, 61, 'one per frame plus one per flushed burst');
    } finally {
        delete window.MessageState;
    }
});

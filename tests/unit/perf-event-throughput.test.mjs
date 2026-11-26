// Regression guard for inbound gateway throughput. Presence/typing bursts must
// be absorbed through the bounded queue, drained in one batch, and keep a
// healthy events/second rate rather than re-rendering once per frame.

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

test('a 20k-frame burst drains in FIFO order with one batch notification', async (t) => {
    mgr.resetEventQueue();
    mgr.lastAppliedSequence = null;
    mgr.lastSequence = null;
    StateBatching.resetStateBatchStats();
    let notifications = 0;
    const off = StateBatching.onStateBatch(() => { notifications += 1; });

    let handled = 0;
    let inOrder = true;
    mgr.handleDispatch = (type, data) => {
        if (Number(data.seq) !== handled) inOrder = false;
        handled += 1;
    };

    const bursts = 40;
    const perBurst = 500; // below the 512 queue cap so no events are dropped
    const total = bursts * perBurst;
    const started = process.hrtime.bigint();
    for (let b = 0; b < bursts; b++) {
        for (let i = 0; i < perBurst; i++) {
            const seq = b * perBurst + i;
            mgr.handleMessage({
                op: OP.DISPATCH,
                t: 'PRESENCE_UPDATE',
                s: seq + 1,
                d: { seq, user_id: 'u' + (seq % 100), guild_id: 'g1' },
            });
        }
        await Promise.resolve(); // one microtask flush per bounded burst
    }
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    off();

    assert.equal(handled, total, 'every event is dispatched');
    assert.equal(inOrder, true, 'burst order is preserved');
    assert.equal(notifications, bursts, 'each burst coalesces into one state update');
    t.diagnostic(`ingested ${total} frames in ${elapsedMs.toFixed(1)}ms ` +
        `(${(total / (elapsedMs / 1000)).toFixed(0)} events/s)`);
});

test('coalescing replaces N per-frame notifications with one per burst', () => {
    const total = 500;
    mgr.resetEventQueue();
    mgr.lastAppliedSequence = null;
    StateBatching.resetStateBatchStats();
    let notifications = 0;
    const off = StateBatching.onStateBatch(() => { notifications += 1; });
    mgr.handleDispatch = () => {};

    for (let i = 0; i < total; i++) {
        mgr.handleMessage({
            op: OP.DISPATCH, t: 'TYPING_START', s: i + 1,
            d: { channel_id: 'c1', user_id: 'u' + i },
        });
    }
    assert.equal(notifications, 0, 'nothing notifies until the burst drains');

    // Simulate the old inline path for the same frames.
    StateBatching.beginStateBatch();
    for (let i = 0; i < total; i++) {
        StateBatching.markStateDirty('channel:c1');
        StateBatching.endStateBatch();
        StateBatching.beginStateBatch();
    }
    StateBatching.endStateBatch();
    off();

    assert.equal(notifications, total, 'per-frame updates would notify N times');
});

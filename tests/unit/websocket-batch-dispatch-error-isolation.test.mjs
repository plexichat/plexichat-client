// One failing gateway handler must not cancel the rest of its burst.
//
// High-frequency dispatches are drained from the coalescing queue by a single
// loop inside one microtask. Before this fix the first handler that threw
// aborted that loop: every later typing / unread / presence frame in the same
// burst was silently dropped (and the microtask rejected unhandled), even
// though the documented contract is that every handler still runs and only
// the timing is coalesced. The synchronous path is already isolated per frame
// by onMessage's try/catch.
//
// Counts and scalars only -- no timing measurements, no DOM deep-diff.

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
    mgr.lastSequence = null;
    mgr.lastAppliedSequence = null;
    StateBatching.resetStateBatchStats();
}

/** Install a minimal MessageState stub; returns a restore function. */
function stubMessageState(overrides = {}) {
    const original = window.MessageState;
    window.MessageState = {
        invalidatePresenceMemo() {},
        refreshMessagePresences() {},
        ...overrides,
    };
    return () => {
        if (original === undefined) delete window.MessageState;
        else window.MessageState = original;
    };
}

function queue(type, sequence, data) {
    mgr.handleMessage({ op: OP.DISPATCH, t: type, s: sequence, d: data });
}

test('one throwing dispatch does not drop the rest of the queued burst', () => {
    reset();
    const calls = [];
    const originalDispatch = mgr.handleDispatch;
    mgr.handleDispatch = (eventType) => {
        calls.push(eventType);
        if (eventType === 'MESSAGE_ACK') throw new Error('malformed ack payload');
    };
    const refreshed = [];
    const restoreMessageState = stubMessageState({
        refreshMessagePresences(ids) { refreshed.push(...ids); },
    });
    const originalConsoleError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    try {
        queue('PRESENCE_UPDATE', 1, { user_id: 'u1', guild_id: 'g1' });
        queue('MESSAGE_ACK', 2, { channel_id: 'c1', user_id: 'u1' });
        queue('TYPING_STOP', 3, { channel_id: 'c1', user_id: 'u2' });
        assert.equal(calls.length, 0, 'batchable frames are deferred, not dispatched inline');

        // Drain synchronously. On the unfixed code this call throws on the
        // MESSAGE_ACK frame and TYPING_STOP never runs.
        assert.equal(mgr.flushEventQueue(), 3);
        assert.deepEqual(
            calls,
            ['PRESENCE_UPDATE', 'MESSAGE_ACK', 'TYPING_STOP'],
            'a failed frame does not cancel later frames',
        );
        assert.deepEqual(refreshed, ['u1'], 'the burst presence patch still runs');
        assert.equal(logged.length, 1, 'the failure is reported once');
        assert.equal(StateBatching.getStateBatchStats().depth, 0, 'the batch is closed');
        assert.equal(StateBatching.getStateBatchStats().batches, 1, 'the burst stayed one batch');
    } finally {
        mgr.handleDispatch = originalDispatch;
        restoreMessageState();
        console.error = originalConsoleError;
    }
});

test('a throwing presence patch cannot skip the batch close', () => {
    reset();
    const originalDispatch = mgr.handleDispatch;
    mgr.handleDispatch = () => {};
    const restoreMessageState = stubMessageState({
        refreshMessagePresences() { throw new Error('detached DOM'); },
    });
    const originalConsoleWarn = console.warn;
    console.warn = () => {};
    try {
        queue('PRESENCE_UPDATE', 1, { user_id: 'u1', guild_id: 'g1' });
        assert.doesNotThrow(() => mgr.flushEventQueue());
        assert.equal(StateBatching.getStateBatchStats().depth, 0, 'the batch is still closed');
        assert.equal(StateBatching.getStateBatchStats().batches, 1);
    } finally {
        mgr.handleDispatch = originalDispatch;
        restoreMessageState();
        console.warn = originalConsoleWarn;
    }
});

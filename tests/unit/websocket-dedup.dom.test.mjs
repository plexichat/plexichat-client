import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// websocket.js uses a Vite-style extensionless relative import
// ('./websocket-dispatch'); teach Node's ESM resolver about it.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// websocket.js touches `window` (WS_OPCODES fallback + cross-chunk export)
// at import time, so the happy-dom globals must exist first.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
const OP = window.WS_OPCODES;

// Stub the dispatch fan-out: the dedup gate lives in handleMessage and must
// be verified independently of whichever UI handler would run downstream.
function recordedDispatch() {
    const calls = [];
    WebSocketManager.handleDispatch = (eventType, data) => calls.push({ eventType, data });
    return calls;
}

function reset(state = {}) {
    WebSocketManager.lastSequence = null;
    WebSocketManager.lastAppliedSequence = state.floor ?? null;
    WebSocketManager.sessionId = null;
    WebSocketManager.canResume = false;
}

test('replayed dispatches below or at the dedup floor are dropped; newer ones are delivered', () => {
    reset();
    const calls = recordedDispatch();

    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 5, d: { id: 'a' } });
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 5, d: { id: 'a' } });
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 4, d: { id: 'old' } });
    assert.equal(calls.length, 1, 'duplicate and out-of-order replays must not reach handlers');

    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 6, d: { id: 'b' } });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map((c) => c.data.id), ['a', 'b']);
    assert.equal(WebSocketManager.lastSequence, 6, 'lastSequence must track every sequenced frame');
});

test('a new-session READY discards the stale dedup floor so low-sequence events replay', () => {
    reset({ floor: 50 });
    const calls = recordedDispatch();

    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'READY', s: 1, d: { session_id: 's2', user: null } });
    // READY itself is delivered even with s=1 << old floor 50.
    assert.equal(calls[0].eventType, 'READY');
    // The floor was cleared before READY was evaluated.
    assert.ok(
        WebSocketManager.lastAppliedSequence === null || WebSocketManager.lastAppliedSequence <= 1,
        'stale floor must not survive a fresh session'
    );

    // Post-READY low-sequence traffic is no longer swallowed by the old floor.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 2, d: { id: 'fresh' } });
    assert.equal(calls.length, 2, 'events after re-identify must not be treated as replays');
});

test('RESUMED carries the latest sequence but does not raise the dedup floor before replays', () => {
    reset({ floor: 3 });
    const calls = recordedDispatch();

    // Server replays buffered events in (3, M] after RESUMED announces M=10.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'RESUMED', s: 10, d: {} });
    assert.equal(calls[calls.length - 1].eventType, 'RESUMED');
    assert.notEqual(WebSocketManager.lastAppliedSequence, 10,
        'raising the floor to M would discard every buffered replay');

    for (const s of [7, 9, 10]) {
        WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s, d: { s } });
    }
    const replayIds = calls.filter((c) => c.eventType === 'MESSAGE_CREATE').map((c) => c.data.s);
    assert.deepEqual(replayIds, [7, 9, 10], 'buffered events between N and M must all be delivered');
});

test('a clean resume (RESUMED at the applied cursor) is still delivered', () => {
    reset({ floor: 3 });
    const calls = recordedDispatch();

    // Nothing was buffered while away, so the server's RESUMED high-water
    // mark equals the client's applied cursor (s === floor). Dropping it as
    // a "replay" would skip the dispatch handler that re-pins Sum
    // subscriptions the server dropped when the old connection closed.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'RESUMED', s: 3, d: {} });
    assert.equal(calls.length, 1, 'a clean-resume RESUMED must reach its handler');
    assert.equal(calls[0].eventType, 'RESUMED');
    assert.equal(WebSocketManager.lastAppliedSequence, 3,
        'RESUMED must not raise the dedup floor');

    // Live traffic after the clean resume still advances the floor normally.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 4, d: { id: 'after' } });
    assert.equal(calls.length, 2, 'post-resume events are delivered');
    assert.equal(WebSocketManager.lastAppliedSequence, 4);
});

test('frames without a sequence never advance the dedup floor', () => {
    reset({ floor: 8 });
    const calls = recordedDispatch();

    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'TYPING_START', d: {} });
    // TYPING_START is a high-frequency event drained from the coalescing
    // queue on a microtask; flush it deterministically before observing the
    // fan-out so the assertion never depends on microtask timing.
    WebSocketManager.flushEventQueue();
    assert.equal(calls.length, 1, 'unsequenced dispatches are always delivered');
    assert.equal(WebSocketManager.lastAppliedSequence, 8, 'unsequenced frames must not move the floor');
});

test('RESUME asks for the applied cursor, not the received one RESUMED inflated', async () => {
    reset({ floor: 3 });
    // Simulate the post-RESUMED divergence: we received M=10 but have only
    // applied up to 3. Sending 10 would make the server replay nothing.
    WebSocketManager.lastSequence = 10;
    WebSocketManager.sessionId = 'sess-1';

    const sent = [];
    const originalSend = WebSocketManager.send;
    const originalGetToken = WebSocketManager.getGatewayToken;
    WebSocketManager.send = (payload) => sent.push(payload);
    WebSocketManager.getGatewayToken = async () => 'tok';
    try {
        await WebSocketManager.resume();
    } finally {
        WebSocketManager.send = originalSend;
        WebSocketManager.getGatewayToken = originalGetToken;
    }

    assert.equal(sent.length, 1, 'resume() must emit exactly one RESUME frame');
    assert.equal(sent[0].op, OP.RESUME);
    assert.equal(
        sent[0].d.seq,
        3,
        'RESUME.seq must be the applied cursor so buffered events in (3, 10] replay'
    );
});

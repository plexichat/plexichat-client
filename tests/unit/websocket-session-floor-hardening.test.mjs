// Regression test for a sequence-handling flaw at the session boundary.
//
// websocket.js clears the dedup floor when a fresh READY arrives, but the
// READY dispatch handler used to immediately re-pin that floor from
// `manager.lastSequence` -- the *received* high-water mark. After a
// re-identify, a READY frame without its own `s` (malformed/hostile) left the
// previous session's high sequence in `lastSequence`, so the re-pin adopted
// it and every low-sequence event of the new session was treated as a replay
// and silently dropped (the client appeared frozen).

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentUser: null, channels: {}, ws: null };
window.AppState = globalThis.AppState;

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
const OP = window.WS_OPCODES;

function reset() {
    WebSocketManager.lastSequence = null;
    WebSocketManager.lastAppliedSequence = null;
    WebSocketManager.sessionId = null;
    WebSocketManager.canResume = false;
    WebSocketManager.seenNotificationIds.clear();
}

// Observe real MESSAGE_CREATE delivery through its downstream handler so the
// real gateway dispatch (including the READY case under test) still runs.
const delivered = [];
globalThis.handleNewMessage = (data) => delivered.push(data.id);

test('an unsequenced READY cannot inherit the previous session cursor as the dedup floor', () => {
    reset();
    delivered.length = 0;
    // High-water mark left over from the previous, now-invalid session.
    WebSocketManager.lastSequence = 100;
    WebSocketManager.lastAppliedSequence = 100;

    // Fresh session READY arrives WITHOUT its own `s`.
    WebSocketManager.handleMessage({
        op: OP.DISPATCH, t: 'READY', d: { session_id: 's2', user: null },
    });

    assert.equal(
        WebSocketManager.lastAppliedSequence, null,
        'the fresh session must not inherit the stale dedup floor',
    );

    // New-session events restart at 1 and must all be delivered.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 1, d: { id: 'first' } });
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 2, d: { id: 'second' } });

    assert.deepEqual(delivered, ['first', 'second'],
        'low-sequence events after an unsequenced READY must not be swallowed');
});

test('a sequenced READY still pins the floor to its own sequence', () => {
    reset();
    delivered.length = 0;
    WebSocketManager.lastSequence = 100;
    WebSocketManager.lastAppliedSequence = 100;

    WebSocketManager.handleMessage({
        op: OP.DISPATCH, t: 'READY', s: 1, d: { session_id: 's3', user: null },
    });
    assert.equal(WebSocketManager.lastAppliedSequence, 1,
        'a sequenced READY must pin the floor to READY.s');

    // Replays at/below the fresh floor are dropped; newer events delivered.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 1, d: { id: 'old' } });
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 2, d: { id: 'new' } });
    assert.deepEqual(delivered, ['new']);
});

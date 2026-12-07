// Regression: a ratchet rotation is a *sequenced* gateway frame. The server
// stamps op-50 RATCHET_UPDATE frames with `s` from the same counter as DISPATCH
// and records them in the session replay buffer, so a stale/duplicate rotation
// can be replayed after a RESUME. The client routed op 50 straight to the
// dispatcher, bypassing the `s <= lastAppliedSequence` replay gate that the
// DISPATCH branch applies. Consequences:
//   * a stale rotation re-invalidated a freshly loaded ratchet interval
//     (duplicate side effect / transient message-decrypt failure), and
//   * the applied cursor never advanced past these frames, so RESUME asked for
//     a stale seq and the server replayed the rotation again on every resume.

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

// Spy on the real downstream side effect of a rotation so the assertions
// prove whether a stale frame actually reached state, not just that a stub was
// (or was not) invoked.
let invalidations = [];
window.invalidateChannelRatchet = (channelId) => {
    invalidations.push(String(channelId));
};

function ratchetFrame(seq, channelId = '42') {
    const frame = { op: OP.RATCHET_UPDATE, t: 'RATCHET_UPDATE', d: { conversation_id: channelId } };
    if (seq !== undefined) frame.s = seq;
    return frame;
}

function reset() {
    WebSocketManager.lastSequence = null;
    WebSocketManager.lastAppliedSequence = null;
    WebSocketManager.sessionId = null;
    WebSocketManager.canResume = false;
    WebSocketManager.seenNotificationIds.clear();
    WebSocketManager.resetEventQueue();
    invalidations = [];
}

test('a sequenced RATCHET_UPDATE applies once and advances the dedup floor', () => {
    reset();
    WebSocketManager.handleMessage(ratchetFrame(5));

    assert.equal(invalidations.length, 1, 'the live rotation must invalidate exactly once');
    assert.equal(invalidations[0], '42');
    assert.equal(
        WebSocketManager.lastAppliedSequence, 5,
        'the applied cursor must include the sequenced ratchet frame',
    );
    assert.equal(WebSocketManager.lastSequence, 5, 'lastSequence must track the frame');
});

test('stale/duplicate RATCHET_UPDATE replays do not re-invalidate the interval', () => {
    reset();
    WebSocketManager.handleMessage(ratchetFrame(5));
    assert.equal(invalidations.length, 1, 'baseline: live rotation applied once');

    WebSocketManager.handleMessage(ratchetFrame(5)); // byte-identical duplicate
    WebSocketManager.handleMessage(ratchetFrame(3)); // older replay
    WebSocketManager.handleMessage(ratchetFrame(4)); // older replay

    assert.equal(
        invalidations.length, 1,
        'replays at/below the applied floor must not re-invalidate the ratchet cache',
    );
    assert.deepEqual(invalidations, ['42']);
});

test('a genuinely newer RATCHET_UPDATE still applies and raises the floor', () => {
    reset();
    WebSocketManager.handleMessage(ratchetFrame(5));
    WebSocketManager.handleMessage(ratchetFrame(6, '99'));

    assert.deepEqual(invalidations, ['42', '99'], 'a new rotation must still be applied');
    assert.equal(WebSocketManager.lastAppliedSequence, 6);
    assert.equal(WebSocketManager.lastSequence, 6);
});

test('an unsequenced RATCHET_UPDATE (legacy server) is still applied', () => {
    reset();
    WebSocketManager.handleMessage(ratchetFrame(undefined));

    assert.equal(invalidations.length, 1, 'unsequenced rotations must not regress to being dropped');
    assert.equal(
        WebSocketManager.lastAppliedSequence, null,
        'an unsequenced frame must not move the applied floor',
    );
});

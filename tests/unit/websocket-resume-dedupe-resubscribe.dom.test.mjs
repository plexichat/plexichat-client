import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// websocket.js uses a Vite-style extensionless relative import
// ('./websocket-dispatch'); teach Node's ESM resolver about it.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// websocket.js touches `window` (WS_OPCODES fallback + cross-chunk export)
// at import time, so the happy-dom globals must exist first. AppState is
// read as a bare global by the dispatch module.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { ws: null, wsReconnectAttempts: 0 };

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
const OP = window.WS_OPCODES;
const realHandleDispatch = WebSocketManager.handleDispatch;

// Restore the real dispatch fan-out (RESUMED -> SumRealtime.resubscribeAll)
// or stub it, per test. The stub records; the real path is exercised with
// leaf recorders on window.SumRealtime / window.LiveUpdate below.
function reset(state = {}) {
    WebSocketManager.handleDispatch = realHandleDispatch;
    WebSocketManager.lastSequence = null;
    WebSocketManager.lastAppliedSequence = state.floor ?? null;
    WebSocketManager.sessionId = null;
    WebSocketManager.canResume = false;
    if (WebSocketManager.seenNotificationIds) WebSocketManager.seenNotificationIds.clear();
    if (typeof WebSocketManager.resetEventQueue === 'function') WebSocketManager.resetEventQueue();
    window.SumRealtime = undefined;
    window.LiveUpdate = undefined;
}

function recordedDispatch() {
    const calls = [];
    WebSocketManager.handleDispatch = (eventType, data) => calls.push({ eventType, data });
    return calls;
}

function installSumRecorder() {
    let count = 0;
    window.SumRealtime = {
        resubscribeAll: () => {
            count += 1;
        },
    };
    return () => count;
}

// WORKBOOK_UPDATE is a synchronous, real-dispatch event routed to
// LiveUpdate.handleGateway, so it can stand in for replayed data traffic
// without pulling in message-rendering globals.
function installLiveRecorder() {
    const calls = [];
    window.LiveUpdate = {
        handleGateway: (eventType, data) => calls.push({ eventType, marker: data?.marker }),
    };
    return calls;
}

function send(t, s, marker) {
    const frame = { op: OP.DISPATCH, t, d: { marker } };
    if (s !== undefined) frame.s = s;
    WebSocketManager.handleMessage(frame);
}

test('clean resume: RESUMED at the applied cursor resubscribes exactly once and does not move the floor', () => {
    reset({ floor: 5 });
    const resubscribes = installSumRecorder();
    const live = installLiveRecorder();

    // Nothing buffered while away: the RESUMED high-water mark equals the
    // applied cursor (s === floor). The dedup gate must exempt RESUMED so
    // the real dispatch handler re-pins Sum subscriptions.
    send('RESUMED', 5, 'resumed');
    assert.equal(resubscribes(), 1, 'clean-resume RESUMED must re-pin Sum subscriptions once');
    assert.equal(WebSocketManager.lastAppliedSequence, 5, 'RESUMED must not raise the dedup floor');
    assert.equal(WebSocketManager.lastSequence, 5);

    // Replayed data at the floor is still a duplicate, and must not
    // trigger a second resubscribe.
    send('WORKBOOK_UPDATE', 5, 'dup-at-floor');
    assert.equal(live.length, 0, 'data at the dedup floor must be dropped');
    assert.equal(resubscribes(), 1);

    // The next live event advances the floor normally; its replay drops.
    send('WORKBOOK_UPDATE', 6, 'next');
    assert.equal(live.length, 1);
    assert.equal(live[0].marker, 'next');
    assert.equal(WebSocketManager.lastAppliedSequence, 6);
    send('WORKBOOK_UPDATE', 6, 'dup-next');
    assert.equal(live.length, 1, 'replayed data after a clean resume must be dropped');
    assert.equal(resubscribes(), 1, 'data replays must never resubscribe');
});

test('buffered resume: RESUMED above the floor resubscribes once and replays in (floor, M] still deliver', () => {
    reset({ floor: 3 });
    const resubscribes = installSumRecorder();
    const live = installLiveRecorder();

    send('RESUMED', 10, 'resumed');
    assert.equal(resubscribes(), 1);
    assert.equal(WebSocketManager.lastAppliedSequence, 3,
        'raising the floor to the RESUMED high-water mark would discard buffered replays');
    assert.equal(WebSocketManager.lastSequence, 10, 'lastSequence still tracks the received mark');

    for (const s of [4, 10]) send('WORKBOOK_UPDATE', s, `s${s}`);
    assert.deepEqual(live.map((c) => c.marker), ['s4', 's10'],
        'buffered events between the cursor and the RESUMED mark must all be delivered');
    assert.equal(WebSocketManager.lastAppliedSequence, 10);

    // Duplicates and stale replays inside the resumed window drop, and
    // none of them resubscribes again.
    send('WORKBOOK_UPDATE', 10, 'dup10');
    send('WORKBOOK_UPDATE', 7, 'stale7');
    assert.equal(live.length, 2);
    assert.equal(resubscribes(), 1);
});

test('RESUMED below the applied floor is still delivered and resubscribes, without lowering the floor', () => {
    reset({ floor: 8 });
    const resubscribes = installSumRecorder();
    const live = installLiveRecorder();

    // RESUMED is a session-boundary marker, not a replayed data event: the
    // exemption is unconditional on its sequence, so a stale mark still
    // re-pins subscriptions instead of being swallowed as a replay.
    send('RESUMED', 3, 'resumed');
    assert.equal(resubscribes(), 1, 'below-floor RESUMED must still reach its handler');
    assert.equal(WebSocketManager.lastAppliedSequence, 8, 'RESUMED must not lower the dedup floor');

    send('WORKBOOK_UPDATE', 8, 'at-floor');
    assert.equal(live.length, 0, 'data at the pre-existing floor is still dropped');
    send('WORKBOOK_UPDATE', 9, 'next');
    assert.equal(live.length, 1);
    assert.equal(WebSocketManager.lastAppliedSequence, 9);
    assert.equal(resubscribes(), 1);
});

test('RESUMED without a usable sequence still resubscribes and leaves the floor untouched', () => {
    for (const frame of [
        { op: OP.DISPATCH, t: 'RESUMED', d: {} },
        { op: OP.DISPATCH, t: 'RESUMED', s: 0, d: {} },
    ]) {
        reset({ floor: 4 });
        const resubscribes = installSumRecorder();
        const live = installLiveRecorder();

        WebSocketManager.handleMessage(frame);
        assert.equal(resubscribes(), 1, `unsequenced RESUMED (s=${frame.s}) must resubscribe`);
        assert.equal(WebSocketManager.lastAppliedSequence, 4,
            `unsequenced RESUMED (s=${frame.s}) must not move the floor`);

        send('WORKBOOK_UPDATE', 5, 'next');
        assert.equal(live.length, 1, 'live traffic after an unsequenced RESUMED is delivered');
        assert.equal(WebSocketManager.lastAppliedSequence, 5);
    }
});

test('RESUMED with no applied floor yet is delivered without pinning the floor to its mark', () => {
    reset({ floor: null });
    const resubscribes = installSumRecorder();
    const live = installLiveRecorder();

    send('RESUMED', 1, 'resumed');
    assert.equal(resubscribes(), 1);
    assert.equal(WebSocketManager.lastAppliedSequence, null,
        'RESUMED must not pin the floor even when no floor exists yet');

    // The event at the RESUMED mark is a genuine replay, not a duplicate:
    // because RESUMED did not advance the floor, it must still deliver.
    send('WORKBOOK_UPDATE', 1, 's1');
    assert.equal(live.length, 1);
    assert.equal(WebSocketManager.lastAppliedSequence, 1);
    send('WORKBOOK_UPDATE', 1, 'dup1');
    assert.equal(live.length, 1);
    assert.equal(resubscribes(), 1);
});

test('RESUMED reaches its handler even when SumRealtime is absent or has no resubscribeAll', () => {
    reset({ floor: 5 });
    const calls = recordedDispatch();
    window.SumRealtime = undefined;

    send('RESUMED', 5, 'resumed');
    assert.equal(calls.length, 1, 'RESUMED must be delivered regardless of SumRealtime');
    assert.equal(calls[0].eventType, 'RESUMED');
    assert.equal(WebSocketManager.lastAppliedSequence, 5);

    // Real dispatch with a SumRealtime that lacks the hook must not throw
    // and must not move the floor.
    reset({ floor: 5 });
    window.SumRealtime = {};
    send('RESUMED', 5, 'resumed');
    assert.equal(WebSocketManager.lastAppliedSequence, 5);

    reset({ floor: 5 });
    window.SumRealtime = { resubscribeAll: 'not-a-function' };
    send('RESUMED', 5, 'resumed');
    assert.equal(WebSocketManager.lastAppliedSequence, 5);
});

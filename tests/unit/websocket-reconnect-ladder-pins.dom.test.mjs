// Ladder-level pins for the gateway reconnect path.
//
// The pieces are covered individually elsewhere:
//   * websocket-reconnect-watchdog-resume.dom.test.mjs pins the exact
//     backoff delays and calls onOpen() directly,
//   * websocket-dedup.dom.test.mjs pins RESUME.seq preferring the applied
//     cursor and the replay floor in isolation.
//
// What was left unpinned is the wiring BETWEEN them: that a real socket
// open (the `onopen` handler assigned by connect()) is what resets the
// backoff counter, and that the applied resume cursor survives the
// onOpen/HELLO boundary so consecutive reconnects keep resuming from the
// last applied event instead of the last received one. A regression there
// (e.g. connect() no longer wiring onopen, or onOpen/HELLO clearing the
// cursor) would pass every existing test but silently turn a resumed
// session into a duplicate replay or a lost-event window.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

// websocket.js reads the bare `AppState` global and opens `new WebSocket(...)`
// when it (re)connects, so both must exist before the module is imported.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { ws: null, wsReconnectAttempts: 0 };

class FakeSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor() {
        this.readyState = FakeSocket.CONNECTING;
        this.sent = [];
    }
    send(payload) {
        this.sent.push(payload);
    }
    close() {
        this.readyState = FakeSocket.CLOSED;
    }
}

globalThis.WebSocket = FakeSocket;
window.WebSocket = FakeSocket;

await import('../../src/js/websocket.js');
const WSM = window.WebSocketManager;
const OP = window.WS_OPCODES;

function withStubbedRandom(value, fn) {
    const originalRandom = Math.random;
    Math.random = () => value;
    try {
        return fn();
    } finally {
        Math.random = originalRandom;
    }
}

function reset() {
    if (WSM.reconnectTimeout) {
        clearTimeout(WSM.reconnectTimeout);
        WSM.reconnectTimeout = null;
    }
    AppState.ws = null;
    AppState.wsReconnectAttempts = 0;
    WSM.url = 'ws://test/gateway';
    WSM.reconnectTimeout = null;
    WSM.heartbeatInterval = null;
    WSM.isTabHidden = false;
    WSM._intentionalDisconnect = false;
    WSM.sessionId = null;
    WSM.canResume = false;
    WSM.lastSequence = null;
    WSM.lastAppliedSequence = null;
    WSM.seenNotificationIds.clear();
    WSM.resetEventQueue();
}

function liveSocket() {
    const socket = new FakeSocket();
    socket.readyState = FakeSocket.OPEN;
    AppState.ws = socket;
    return socket;
}

test('a successful socket open resets the backoff ladder to its first rung', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const first = liveSocket();

    first.readyState = FakeSocket.CLOSED; // the transport is already gone when onclose fires
    withStubbedRandom(0, () => {
        WSM.onClose({ code: 4000, reason: '', target: first });
        assert.equal(AppState.wsReconnectAttempts, 1);
        assert.ok(WSM.reconnectTimeout, 'the outage queued a retry');

        t.mock.timers.tick(2000);
        const second = AppState.ws;
        assert.notEqual(second, first, 'the retry opened a fresh socket');

        // The browser fires the fresh socket's open event. That event is the
        // only signal that the reconnect succeeded, so it must be the thing
        // that restarts the ladder.
        second.onopen();
        assert.equal(AppState.wsReconnectAttempts, 0,
            'a successful open restarts the attempt counter');

        // The next outage must wait the first rung (2000ms) again, not the
        // second rung (4000ms) an unreseted counter would produce.
        second.readyState = FakeSocket.CLOSED;
        WSM.onClose({ code: 4000, reason: '', target: second });
        assert.equal(AppState.wsReconnectAttempts, 1);

        t.mock.timers.tick(1999);
        assert.equal(AppState.ws, second, 'no retry before the first rung elapses');
        t.mock.timers.tick(1);
        assert.notEqual(AppState.ws, second, 'the second outage retried at the first rung');
    });
    t.mock.timers.reset();
});

test('resume keeps the applied cursor across reconnect cycles and drops replayed duplicates', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const real = {
        startHeartbeat: WSM.startHeartbeat,
        send: WSM.send,
        getGatewayToken: WSM.getGatewayToken,
        handleDispatch: WSM.handleDispatch,
    };
    const frames = [];
    const dispatched = [];
    WSM.startHeartbeat = () => {};
    WSM.send = (payload) => frames.push(payload);
    WSM.getGatewayToken = async () => 'tok';
    WSM.handleDispatch = (eventType, data) => dispatched.push({ eventType, s: data?.s });

    try {
        const first = liveSocket();
        WSM.sessionId = 'sess-1';
        WSM.canResume = true;
        // Post-RESUMED divergence: the server announced M=10 but only 3
        // events were actually applied before the socket dropped.
        WSM.lastSequence = 10;
        WSM.lastAppliedSequence = 3;
        AppState.wsReconnectAttempts = 1;

        first.readyState = FakeSocket.CLOSED; // the transport is already gone when onclose fires
        withStubbedRandom(0, () => {
            WSM.onClose({ code: 4000, reason: '', target: first });
            t.mock.timers.tick(4000);
        });
        const second = AppState.ws;
        assert.notEqual(second, first);
        second.onopen();
        assert.equal(AppState.wsReconnectAttempts, 0);
        assert.equal(WSM.lastAppliedSequence, 3,
            'a successful open must not discard the applied resume cursor');

        WSM.handleMessage({ op: OP.HELLO, d: { heartbeat_interval: 30000 } });
        await Promise.resolve();
        assert.equal(frames.length, 1, 'HELLO resumed the session instead of re-identifying');
        assert.equal(frames[0].op, OP.RESUME);
        assert.equal(frames[0].d.seq, 3,
            'RESUME must continue from the applied cursor, not the received one');

        // The server replays RESUMED (high-water 10) followed by the events
        // buffered in (3, 10]. RESUMED must not raise the floor, or every one
        // of them would be discarded as a duplicate.
        WSM.handleMessage({ op: OP.DISPATCH, t: 'RESUMED', s: 10, d: {} });
        for (const s of [4, 8, 10]) {
            WSM.handleMessage({ op: OP.DISPATCH, t: 'WORKBOOK_UPDATE', s, d: { s } });
        }
        assert.deepEqual(dispatched.filter((e) => e.eventType !== 'RESUMED').map((e) => e.s),
            [4, 8, 10],
            'buffered events between the cursor and RESUMED must all be delivered');

        // The same events delivered again after the resume are replays.
        WSM.handleMessage({ op: OP.DISPATCH, t: 'WORKBOOK_UPDATE', s: 8, d: { s: 8 } });
        WSM.handleMessage({ op: OP.DISPATCH, t: 'WORKBOOK_UPDATE', s: 10, d: { s: 10 } });
        assert.deepEqual(dispatched.filter((e) => e.eventType !== 'RESUMED').map((e) => e.s),
            [4, 8, 10],
            'duplicate events after a resume must not be re-applied');

        WSM.handleMessage({ op: OP.DISPATCH, t: 'WORKBOOK_UPDATE', s: 11, d: { s: 11 } });
        assert.equal(WSM.lastAppliedSequence, 11);

        // A second outage: the next RESUME continues from the newly applied
        // cursor, proving continuity across consecutive reconnect cycles.
        second.readyState = FakeSocket.CLOSED;
        withStubbedRandom(0, () => {
            WSM.onClose({ code: 4000, reason: '', target: second });
            t.mock.timers.tick(2000);
        });
        const third = AppState.ws;
        assert.notEqual(third, second);
        third.onopen();
        WSM.handleMessage({ op: OP.HELLO, d: { heartbeat_interval: 30000 } });
        await Promise.resolve();
        assert.equal(frames.length, 2);
        assert.equal(frames[1].d.seq, 11,
            'the resumed cursor keeps advancing across reconnect cycles');
    } finally {
        WSM.startHeartbeat = real.startHeartbeat;
        WSM.send = real.send;
        WSM.getGatewayToken = real.getGatewayToken;
        WSM.handleDispatch = real.handleDispatch;
        t.mock.timers.reset();
    }
});

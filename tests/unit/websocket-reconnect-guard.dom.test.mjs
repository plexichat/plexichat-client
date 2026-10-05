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
const realStopHeartbeat = WSM.stopHeartbeat;

function reset(overrides = {}) {
    AppState.ws = null;
    AppState.wsReconnectAttempts = 0;
    WSM.url = 'ws://test/gateway';
    WSM.reconnectTimeout = null;
    WSM.heartbeatInterval = null;
    WSM.isTabHidden = false;
    WSM._intentionalDisconnect = false;
    Object.assign(WSM, overrides);
}

test('disconnect() does not schedule a reconnect when the close event arrives', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const socket = new FakeSocket();
    AppState.ws = socket;

    WSM.disconnect();
    assert.equal(AppState.ws, null, 'the socket handle is dropped');

    // The browser delivers the close of the socket we just closed.
    WSM.onClose({ code: 1000, reason: 'client', target: socket });

    assert.equal(WSM.reconnectTimeout, null, 'no reconnect is queued');
    assert.equal(AppState.wsReconnectAttempts, 0, 'the attempt counter is untouched');
    t.mock.timers.reset();
});

test('a stale close after reconnect() leaves the new socket heartbeat alone', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const oldSocket = new FakeSocket();
    AppState.ws = oldSocket;
    let stopHeartbeatCalls = 0;
    WSM.stopHeartbeat = () => {
        stopHeartbeatCalls += 1;
    };

    WSM.reconnect();
    const newSocket = AppState.ws;
    assert.ok(newSocket && newSocket !== oldSocket, 'a fresh socket replaced the old one');

    // The new connection's keepalive is running.
    WSM.heartbeatInterval = 123;

    // The old socket's close finally lands.
    WSM.onClose({ code: 1006, reason: '', target: oldSocket });

    assert.equal(stopHeartbeatCalls, 0, 'the new socket keeps its heartbeat');
    assert.equal(WSM.heartbeatInterval, 123, 'the heartbeat timer is left running');
    assert.equal(WSM.reconnectTimeout, null, 'the stale close schedules nothing');

    WSM.stopHeartbeat = realStopHeartbeat;
    t.mock.timers.reset();
});

test('a reconnect scheduled before an intentional disconnect is dropped at fire time', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    WSM.scheduleReconnect();
    assert.ok(WSM.reconnectTimeout, 'a reconnect is scheduled');

    // The user logs out before the timer fires.
    WSM._intentionalDisconnect = true;
    t.mock.timers.tick(60000);

    assert.equal(connects, 0, 'the pending reconnect is abandoned');
    t.mock.timers.reset();
});

test('a reconnect scheduled before a live socket appears is dropped at fire time', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    WSM.scheduleReconnect();
    assert.ok(WSM.reconnectTimeout, 'a reconnect is scheduled');

    // Another path (visibility handler) already opened a socket.
    WSM.isConnected = () => true;
    t.mock.timers.tick(60000);

    assert.equal(connects, 0, 'no second socket is opened');
    WSM.isConnected = () => false;
    t.mock.timers.reset();
});

test('an unexpected drop still schedules a reconnect', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const socket = new FakeSocket();
    AppState.ws = socket;

    // A genuine transport drop with no intentional flag set.
    WSM.onClose({ code: 1006, reason: 'abnormal', target: socket });

    assert.ok(WSM.reconnectTimeout, 'a dropped connection is retried');
    t.mock.timers.reset();
});

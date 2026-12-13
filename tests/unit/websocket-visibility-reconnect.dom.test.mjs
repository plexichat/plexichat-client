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
const realConnect = WSM.connect;
const realIsConnected = WSM.isConnected;

// One listener for the whole file: each test resets WSM state, then drives
// document.hidden + visibilitychange exactly like the browser does.
WSM.setupVisibilityHandler();

function setHidden(hidden) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

function fireVisibility() {
    document.dispatchEvent(new window.Event('visibilitychange'));
}

function reset() {
    AppState.ws = null;
    AppState.wsReconnectAttempts = 0;
    WSM.url = 'ws://test/gateway';
    WSM.reconnectTimeout = null;
    WSM.heartbeatInterval = null;
    WSM.isTabHidden = false;
    WSM.wasConnectedBeforeHide = false;
    WSM.reconnectPendingBeforeHide = false;
    WSM._intentionalDisconnect = false;
    WSM.connect = realConnect;
    WSM.isConnected = realIsConnected;
    setHidden(false);
}

test('a retry queued during an outage resumes when the tab becomes visible again', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    // The gateway is down and a backoff retry is queued.
    WSM.scheduleReconnect();
    assert.ok(WSM.reconnectTimeout, 'a retry is queued');

    // The user switches away: the pending retry is cleared while hidden.
    setHidden(true);
    fireVisibility();
    assert.equal(WSM.reconnectTimeout, null, 'the retry timer is cleared while hidden');

    // Coming back must resume the reconnect loop, not strand the client.
    setHidden(false);
    fireVisibility();
    assert.equal(connects, 1, 'returning to the tab retries the connection');

    t.mock.timers.reset();
});

test('a socket that dropped while hidden still reconnects on return', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connected = true;
    let connects = 0;
    WSM.isConnected = () => connected;
    WSM.connect = () => {
        connects += 1;
    };

    setHidden(true);
    fireVisibility();
    // The transport dies while the tab is in the background.
    connected = false;

    setHidden(false);
    fireVisibility();
    assert.equal(connects, 1, 'a previously live connection is retried');

    t.mock.timers.reset();
});

test('logout while hidden does not resurrect the connection on return', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    WSM.scheduleReconnect();
    setHidden(true);
    fireVisibility();

    // The user logs out before returning to the tab.
    WSM.disconnect();

    setHidden(false);
    fireVisibility();
    assert.equal(connects, 0, 'an intentional disconnect is not retried');

    t.mock.timers.reset();
});

test('a connection attempt that fails while hidden is retried on return', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    // A handshake is in flight when the user switches away.
    const socket = new FakeSocket(); // CONNECTING
    AppState.ws = socket;
    setHidden(true);
    fireVisibility();

    // The attempt fails in the background: onClose() deliberately does
    // nothing while the tab is hidden, so no retry timer is queued.
    socket.readyState = FakeSocket.CLOSED;
    WSM.onClose({ code: 1006, reason: '', target: socket });
    assert.equal(WSM.reconnectTimeout, null, 'a hidden close schedules nothing');

    setHidden(false);
    fireVisibility();
    assert.equal(connects, 1, 'returning must retry the lost connection attempt');

    t.mock.timers.reset();
});

test('returning while the handshake is still in flight does not stack a second socket', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    AppState.ws = new FakeSocket(); // CONNECTING
    setHidden(true);
    fireVisibility();
    setHidden(false);
    fireVisibility();

    assert.equal(connects, 0, 'the in-flight attempt keeps the connection slot');

    t.mock.timers.reset();
});

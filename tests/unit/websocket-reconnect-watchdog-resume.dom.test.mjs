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

const real = {
    connect: WSM.connect,
    isConnected: WSM.isConnected,
    send: WSM.send,
    identify: WSM.identify,
    resume: WSM.resume,
    reconnect: WSM.reconnect,
    scheduleReconnect: WSM.scheduleReconnect,
    startHeartbeat: WSM.startHeartbeat,
    stopHeartbeat: WSM.stopHeartbeat,
    getGatewayToken: WSM.getGatewayToken,
};

function reset(overrides = {}) {
    if (WSM.reconnectTimeout) {
        clearTimeout(WSM.reconnectTimeout);
        WSM.reconnectTimeout = null;
    }
    AppState.ws = null;
    AppState.wsReconnectAttempts = 0;
    WSM.url = 'ws://test/gateway';
    WSM.heartbeatInterval = null;
    WSM.heartbeatMs = null;
    WSM._lastHeartbeatAckAt = null;
    WSM._certWarningShown = false;
    WSM.isTabHidden = false;
    WSM.wasConnectedBeforeHide = false;
    WSM.reconnectPendingBeforeHide = false;
    WSM._intentionalDisconnect = false;
    WSM.sessionId = null;
    WSM.canResume = false;
    WSM.lastSequence = null;
    WSM.lastAppliedSequence = null;
    WSM.connect = real.connect;
    WSM.isConnected = real.isConnected;
    WSM.send = real.send;
    WSM.identify = real.identify;
    WSM.resume = real.resume;
    WSM.reconnect = real.reconnect;
    WSM.scheduleReconnect = real.scheduleReconnect;
    WSM.startHeartbeat = real.startHeartbeat;
    WSM.stopHeartbeat = real.stopHeartbeat;
    WSM.getGatewayToken = real.getGatewayToken;
    Object.assign(WSM, overrides);
}

function withStubbedRandomZero(fn) {
    const originalRandom = Math.random;
    Math.random = () => 0;
    try {
        return fn();
    } finally {
        Math.random = originalRandom;
    }
}

// ---------------------------------------------------------------------------
// Heartbeat watchdog (zombie-socket detection)
// ---------------------------------------------------------------------------

test('heartbeat tick sends HEARTBEAT with the last received sequence while ACKs are fresh', () => {
    reset();
    const sent = [];
    WSM.send = (payload) => sent.push(payload);
    WSM.lastSequence = 42;

    const originalSetInterval = globalThis.setInterval;
    let tickFn = null;
    let tickDelay = null;
    globalThis.setInterval = (fn, delay) => {
        tickFn = fn;
        tickDelay = delay;
        return 4242;
    };
    try {
        WSM.startHeartbeat(30000);
        assert.equal(tickDelay, 30000);
        assert.equal(WSM.heartbeatMs, 30000);
        // startHeartbeat stamps the ACK clock, so an immediate tick is fresh.
        WSM._lastHeartbeatAckAt = Date.now();
        tickFn();
    } finally {
        globalThis.setInterval = originalSetInterval;
    }

    assert.equal(sent.length, 1);
    assert.equal(sent[0].op, OP.HEARTBEAT);
    assert.equal(sent[0].d, 42, 'HEARTBEAT carries lastSequence, not the applied cursor');
});

test('heartbeat watchdog at exactly two intervals still sends instead of reconnecting', () => {
    reset();
    const sent = [];
    let reconnects = 0;
    WSM.send = (payload) => sent.push(payload);
    WSM.reconnect = () => {
        reconnects += 1;
    };
    WSM.lastSequence = 7;

    const originalSetInterval = globalThis.setInterval;
    const originalNow = Date.now;
    let tickFn = null;
    globalThis.setInterval = (fn) => {
        tickFn = fn;
        return 4242;
    };
    Date.now = () => 1000000;
    try {
        WSM.startHeartbeat(3000);
        // Exactly at the 2*interval boundary: the check is strict >, so the
        // socket is still considered alive and a heartbeat goes out.
        WSM._lastHeartbeatAckAt = 1000000 - 6000;
        tickFn();
    } finally {
        globalThis.setInterval = originalSetInterval;
        Date.now = originalNow;
    }

    assert.equal(reconnects, 0, 'boundary tick must not force a reconnect');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].op, OP.HEARTBEAT);
});

test('heartbeat watchdog past two intervals stops heartbeat, reconnects, and sends nothing', () => {
    reset();
    const order = [];
    const sent = [];
    WSM.send = (payload) => sent.push(payload);
    WSM.reconnect = () => {
        order.push('reconnect');
    };
    WSM.lastSequence = 7;

    const originalSetInterval = globalThis.setInterval;
    const originalNow = Date.now;
    let tickFn = null;
    globalThis.setInterval = (fn) => {
        tickFn = fn;
        return 4242;
    };
    Date.now = () => 1000000;
    try {
        WSM.startHeartbeat(3000);
        // One ms past the boundary: the socket is a zombie.
        WSM._lastHeartbeatAckAt = 1000000 - 6001;
        // Record stopHeartbeat from here on (startHeartbeat already called it).
        WSM.stopHeartbeat = () => {
            order.push('stopHeartbeat');
            WSM.heartbeatInterval = null;
        };
        tickFn();
    } finally {
        globalThis.setInterval = originalSetInterval;
        Date.now = originalNow;
    }

    assert.deepEqual(order, ['stopHeartbeat', 'reconnect'],
        'watchdog must stop the dead heartbeat before forcing reconnect');
    assert.equal(sent.length, 0, 'no heartbeat is sent into the zombie socket');
    assert.equal(WSM.heartbeatInterval, null);
});

test('HEARTBEAT_ACK refreshes the watchdog clock', () => {
    reset();
    const originalNow = Date.now;
    Date.now = () => 2000000;
    try {
        WSM._lastHeartbeatAckAt = 123;
        WSM.handleMessage({ op: OP.HEARTBEAT_ACK });
    } finally {
        Date.now = originalNow;
    }
    assert.equal(WSM._lastHeartbeatAckAt, 2000000);
});

// ---------------------------------------------------------------------------
// HELLO branch: resume only when a resumable session actually exists
// ---------------------------------------------------------------------------

test('HELLO resumes only when canResume is set and a sessionId exists', () => {
    reset();
    let resumes = 0;
    let identifies = 0;
    WSM.startHeartbeat = () => {};
    WSM.resume = () => {
        resumes += 1;
    };
    WSM.identify = () => {
        identifies += 1;
    };

    const cases = [
        // [canResume, sessionId, expectedResumes, expectedIdentifies]
        [true, 'sess-1', 1, 0],
        [true, null, 0, 1],
        [false, 'sess-1', 0, 1],
        [false, null, 0, 1],
    ];
    for (const [canResume, sessionId, wantResumes, wantIdentifies] of cases) {
        resumes = 0;
        identifies = 0;
        WSM.canResume = canResume;
        WSM.sessionId = sessionId;
        WSM.handleMessage({ op: OP.HELLO, d: { heartbeat_interval: 30000 } });
        assert.equal(resumes, wantResumes, `canResume=${canResume} sessionId=${sessionId} resumes`);
        assert.equal(identifies, wantIdentifies, `canResume=${canResume} sessionId=${sessionId} identifies`);
    }
});

test('server RECONNECT opcode forces an immediate reconnect', () => {
    reset();
    let reconnects = 0;
    WSM.reconnect = () => {
        reconnects += 1;
    };
    WSM.handleMessage({ op: OP.RECONNECT });
    assert.equal(reconnects, 1);
});

// ---------------------------------------------------------------------------
// INVALID_SESSION semantics
// ---------------------------------------------------------------------------

test('INVALID_SESSION resumable payloads keep the session and schedule a reconnect', () => {
    reset();
    let scheduled = 0;
    let identifies = 0;
    WSM.scheduleReconnect = () => {
        scheduled += 1;
    };
    WSM.identify = () => {
        identifies += 1;
    };

    for (const d of [true, { resumable: true }]) {
        scheduled = 0;
        identifies = 0;
        WSM.sessionId = 'sess-keep';
        WSM.canResume = true;
        WSM.handleMessage({ op: OP.INVALID_SESSION, d });
        assert.equal(scheduled, 1, `d=${JSON.stringify(d)} must schedule a reconnect`);
        assert.equal(identifies, 0);
        assert.equal(WSM.sessionId, 'sess-keep', 'resumable INVALID_SESSION keeps sessionId');
        assert.equal(WSM.canResume, true, 'resumable INVALID_SESSION keeps canResume');
    }
});

test('INVALID_SESSION false clears the session and re-identifies after 1000ms', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let identifies = 0;
    WSM.identify = () => {
        identifies += 1;
    };
    WSM.sessionId = 'sess-dead';
    WSM.canResume = true;

    WSM.handleMessage({ op: OP.INVALID_SESSION, d: false });
    assert.equal(WSM.sessionId, null, 'non-resumable INVALID_SESSION clears sessionId');
    assert.equal(WSM.canResume, false, 'non-resumable INVALID_SESSION clears canResume');
    assert.equal(identifies, 0, 're-identify is deferred, not immediate');

    t.mock.timers.tick(999);
    assert.equal(identifies, 0);
    t.mock.timers.tick(1);
    assert.equal(identifies, 1, 'identify fires exactly at 1000ms');
    t.mock.timers.reset();
});

// ---------------------------------------------------------------------------
// RESUME fallback when it cannot be sent
// ---------------------------------------------------------------------------

test('resume() falls back to identify without sending RESUME when token or session is missing', async () => {
    reset();
    const sent = [];
    let identifies = 0;
    WSM.send = (payload) => sent.push(payload);
    WSM.identify = () => {
        identifies += 1;
    };

    const cases = [
        ['', 'sess-1'],
        ['tok', null],
        ['', null],
    ];
    for (const [token, sessionId] of cases) {
        sent.length = 0;
        identifies = 0;
        WSM.sessionId = sessionId;
        WSM.getGatewayToken = async () => token;
        await WSM.resume();
        assert.equal(sent.length, 0, `token=${token} session=${sessionId} must not send RESUME`);
        assert.equal(identifies, 1, `token=${token} session=${sessionId} must fall back to identify`);
    }
});

test('resume() seq falls back to the received cursor, then to 0', async () => {
    reset();
    const sent = [];
    WSM.send = (payload) => sent.push(payload);
    WSM.getGatewayToken = async () => 'tok';
    WSM.sessionId = 'sess-9';

    WSM.lastAppliedSequence = null;
    WSM.lastSequence = 9;
    await WSM.resume();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].op, OP.RESUME);
    assert.equal(sent[0].d.token, 'tok');
    assert.equal(sent[0].d.session_id, 'sess-9');
    assert.equal(sent[0].d.seq, 9, 'no applied cursor yet: resume from the received cursor');

    sent.length = 0;
    WSM.lastSequence = null;
    await WSM.resume();
    assert.equal(sent[0].d.seq, 0, 'no cursor at all: resume from 0');
});

// ---------------------------------------------------------------------------
// onOpen keeps the resume flag alive across a reconnect
// ---------------------------------------------------------------------------

test('onOpen resets the attempt counter but preserves canResume', () => {
    reset();
    WSM.canResume = true;
    AppState.wsReconnectAttempts = 7;
    WSM.onOpen();
    assert.equal(AppState.wsReconnectAttempts, 0);
    assert.equal(WSM.canResume, true, 'HELLO after reconnect must still take the resume branch');
    assert.equal(WSM._certWarningShown, false);

    reset();
    WSM.canResume = false;
    AppState.wsReconnectAttempts = 3;
    WSM.onOpen();
    assert.equal(AppState.wsReconnectAttempts, 0);
    assert.equal(WSM.canResume, false);
});

// ---------------------------------------------------------------------------
// Deterministic backoff scheduling
// ---------------------------------------------------------------------------

test('scheduleReconnect is idempotent while pending and fires at the exact backoff delay', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    withStubbedRandomZero(() => {
        WSM.scheduleReconnect();
        assert.equal(AppState.wsReconnectAttempts, 1);
        assert.ok(WSM.reconnectTimeout, 'a reconnect timer is queued');
        const pending = WSM.reconnectTimeout;

        // A second call while one is pending must not bump the counter or
        // replace the timer (which would double the backoff / double-connect).
        WSM.scheduleReconnect();
        assert.equal(AppState.wsReconnectAttempts, 1, 'duplicate schedule must not increment attempts');
        assert.equal(WSM.reconnectTimeout, pending, 'duplicate schedule must keep the original timer');

        // Attempt 1 with zero jitter: min(1000 * 2**1, 30000) = 2000ms.
        t.mock.timers.tick(1999);
        assert.equal(connects, 0);
        t.mock.timers.tick(1);
        assert.equal(connects, 1, 'reconnect fires exactly at 2000ms');
        assert.equal(WSM.reconnectTimeout, null, 'timer handle is cleared after firing');
    });
    t.mock.timers.reset();
});

test('scheduleReconnect caps the backoff at 30000ms', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };
    AppState.wsReconnectAttempts = 20;

    withStubbedRandomZero(() => {
        WSM.scheduleReconnect();
        assert.equal(AppState.wsReconnectAttempts, 21);
        t.mock.timers.tick(29999);
        assert.equal(connects, 0, 'capped backoff must not fire early');
        t.mock.timers.tick(1);
        assert.equal(connects, 1, 'capped backoff fires at 30000ms');
    });
    t.mock.timers.reset();
});

test('a reconnect timer firing while the tab is hidden does not connect', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    let connects = 0;
    WSM.connect = () => {
        connects += 1;
    };

    withStubbedRandomZero(() => {
        WSM.scheduleReconnect();
        WSM.isTabHidden = true;
        t.mock.timers.tick(60000);
        assert.equal(connects, 0, 'hidden tab must not open a socket at fire time');
        assert.equal(WSM.reconnectTimeout, null, 'fired timer handle is still cleared');
        assert.equal(AppState.wsReconnectAttempts, 1);
    });
    t.mock.timers.reset();
});

// ---------------------------------------------------------------------------
// Close-code classes in onClose
// ---------------------------------------------------------------------------

test('onClose with a resumable code and a session marks canResume and schedules a reconnect', () => {
    reset();
    const socket = new FakeSocket();
    AppState.ws = socket;
    WSM.sessionId = 'sess-1';
    WSM.canResume = false;

    WSM.onClose({ code: 4000, reason: '', target: socket });
    assert.equal(WSM.canResume, true, 'resumable close with a session enables resume');
    assert.equal(AppState.wsReconnectAttempts, 1);
    assert.ok(WSM.reconnectTimeout, 'resumable close schedules a reconnect');

    if (WSM.reconnectTimeout) {
        clearTimeout(WSM.reconnectTimeout);
        WSM.reconnectTimeout = null;
    }
});

test('onClose with a resumable code but no session schedules reconnect without enabling resume', () => {
    reset();
    const socket = new FakeSocket();
    AppState.ws = socket;
    WSM.sessionId = null;
    WSM.canResume = false;

    WSM.onClose({ code: 4000, reason: '', target: socket });
    assert.equal(WSM.canResume, false, 'no session to resume');
    assert.equal(AppState.wsReconnectAttempts, 1, 'fallback path still retries the connection');
    assert.ok(WSM.reconnectTimeout);

    if (WSM.reconnectTimeout) {
        clearTimeout(WSM.reconnectTimeout);
        WSM.reconnectTimeout = null;
    }
});

test('onClose with a non-reconnectable auth code schedules nothing and stops heartbeat', () => {
    reset();
    const socket = new FakeSocket();
    AppState.ws = socket;
    WSM.heartbeatInterval = 123;

    WSM.onClose({ code: 4011, reason: '', target: socket });
    assert.equal(WSM.reconnectTimeout, null, 'non-reconnectable code must not queue a retry');
    assert.equal(AppState.wsReconnectAttempts, 0, 'attempt counter untouched');
    assert.equal(WSM.heartbeatInterval, null, 'heartbeat is stopped on close');
});

test('onClose 4015 shows an outdated-version toast and does not reconnect', () => {
    reset();
    const toasts = [];
    window.showToast = (message, kind) => toasts.push([message, kind]);
    const socket = new FakeSocket();
    AppState.ws = socket;

    try {
        WSM.onClose({ code: 4015, reason: '', target: socket });
    } finally {
        delete window.showToast;
    }

    assert.equal(toasts.length, 1);
    assert.equal(toasts[0][1], 'error');
    assert.equal(WSM.reconnectTimeout, null);
    assert.equal(AppState.wsReconnectAttempts, 0);
});

test('onClose 4004 clears the session and defers auth-failure handling by 1000ms', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    reset();
    const toasts = [];
    const authFailures = [];
    window.showToast = (message, kind) => toasts.push([message, kind]);
    globalThis.handleAuthFailure = (message) => authFailures.push(message);
    const socket = new FakeSocket();
    AppState.ws = socket;
    WSM.sessionId = 'sess-dead';
    WSM.canResume = true;

    try {
        WSM.onClose({ code: 4004, reason: '', target: socket });
        assert.equal(WSM.sessionId, null, 'auth failure clears the session');
        assert.equal(toasts.length, 1);
        assert.equal(toasts[0][1], 'error');
        assert.equal(WSM.reconnectTimeout, null, '4004 must not schedule a reconnect');
        assert.equal(AppState.wsReconnectAttempts, 0);
        assert.equal(authFailures.length, 0, 'auth handling is deferred');

        t.mock.timers.tick(999);
        assert.equal(authFailures.length, 0);
        t.mock.timers.tick(1);
        assert.equal(authFailures.length, 1, 'auth handling fires at 1000ms');
        assert.equal(authFailures[0], 'WebSocket auth failed (code 4004)');
    } finally {
        delete window.showToast;
        delete globalThis.handleAuthFailure;
        t.mock.timers.reset();
    }
});

// A same-tab account switch keeps this tab's modules loaded. The gateway's
// reconnect bookkeeping (queued retry, exponential backoff counter, resumable
// session id) belongs to the identity that opened the connection:
// reconcileUserScopedCache() never reset it, so a retry queued for account A
// could fire after the switch, open a socket with B's credentials while still
// advertising A's session (HELLO -> RESUME for a session that is not ours),
// and B's first retry inherited A's backoff (up to 30s). Regression test for
// that cross-account continuation.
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

const AppState = { ws: null, wsReconnectAttempts: 0 };
globalThis.AppState = AppState;
window.AppState = AppState;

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
const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');
const WSM = window.WebSocketManager;
assert.ok(WSM, 'gateway manager singleton must be installed');

// Mirror the state a dropped socket for the previous account leaves behind:
// a retry queued with a grown backoff and a resumable session id.
function seedPreviousAccountRetry() {
    WSM.sessionId = 'session-account-a';
    WSM.canResume = true;
    AppState.wsReconnectAttempts = 4;
    let fired = 0;
    WSM.reconnectTimeout = setTimeout(() => { fired += 1; }, 5000);
    return () => fired;
}

test('an account switch clears the previous account retry, backoff and resume state', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    localStorage.clear();
    reconcileUserScopedCache('user-a'); // first boot records A, clears nothing
    const fired = seedPreviousAccountRetry();

    reconcileUserScopedCache('user-b');

    assert.equal(WSM.reconnectTimeout, null, 'the queued retry is cancelled');
    assert.equal(AppState.wsReconnectAttempts, 0, 'the new account starts a fresh backoff');
    assert.equal(WSM.sessionId, null, 'no RESUME may be sent for the previous session');
    assert.equal(WSM.canResume, false, 'the next connection must IDENTIFY');
    t.mock.timers.tick(120000);
    assert.equal(fired(), 0, 'the previous account retry never fires');
    t.mock.timers.reset();
});

test('a repeated boot for the same account keeps the live gateway session', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    localStorage.clear();
    reconcileUserScopedCache('user-c'); // establishes C, clearing B's leftovers
    WSM.sessionId = 'session-account-c';
    WSM.canResume = true;
    AppState.wsReconnectAttempts = 2;
    WSM.reconnectTimeout = setTimeout(() => {}, 5000);

    reconcileUserScopedCache('user-c');

    assert.equal(WSM.sessionId, 'session-account-c');
    assert.equal(WSM.canResume, true);
    assert.equal(AppState.wsReconnectAttempts, 2);
    assert.notEqual(WSM.reconnectTimeout, null);
    if (WSM.reconnectTimeout) clearTimeout(WSM.reconnectTimeout);
    WSM.reconnectTimeout = null;
    t.mock.timers.reset();
});

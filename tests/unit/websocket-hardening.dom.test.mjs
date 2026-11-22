import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
const OP = window.WS_OPCODES;

function recordedDispatch() {
    const calls = [];
    WebSocketManager.handleDispatch = (eventType, data) => calls.push({ eventType, data });
    return calls;
}

function reset() {
    WebSocketManager.lastSequence = null;
    WebSocketManager.lastAppliedSequence = null;
    WebSocketManager.sessionId = null;
    WebSocketManager.canResume = false;
}

test('an infinite/malformed sequence cannot poison the replay dedup floor', () => {
    reset();
    const calls = recordedDispatch();

    // A hostile frame carrying s=Infinity used to be written straight into
    // lastAppliedSequence, after which every later dispatch (s <= Infinity)
    // was silently dropped as a "replay" -- total event silence.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: Infinity, d: { id: 'poison' } });
    assert.notEqual(WebSocketManager.lastAppliedSequence, Infinity, 'dedup floor must reject Infinity');
    assert.equal(WebSocketManager.lastSequence, null, 'invalid sequence must not advance lastSequence');

    // A legitimate low sequence must still reach its handler.
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 1, d: { id: 'legit' } });
    assert.equal(calls.length, 2, 'legitimate events must not be swallowed as replays');
    assert.deepEqual(calls.map((c) => c.data.id), ['poison', 'legit']);
});

test('other malformed sequences (negative, fractional, object) are ignored at ingress', () => {
    for (const bad of [-1, 1.5, NaN, {}, [], true]) {
        reset();
        recordedDispatch();
        WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: bad, d: { id: 'bad' } });
        assert.equal(WebSocketManager.lastSequence, null, `bad sequence ${String(bad)} advanced lastSequence`);
        assert.equal(WebSocketManager.lastAppliedSequence, null, `bad sequence ${String(bad)} poisoned the dedup floor`);
    }
});

test('valid sequences (including numeric strings) still advance the dedup floor', () => {
    reset();
    const calls = recordedDispatch();

    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: '5', d: { id: 'a' } });
    assert.equal(WebSocketManager.lastAppliedSequence, 5);
    assert.equal(WebSocketManager.lastSequence, 5);
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 5, d: { id: 'dup' } });
    WebSocketManager.handleMessage({ op: OP.DISPATCH, t: 'MESSAGE_CREATE', s: 4, d: { id: 'old' } });
    assert.equal(calls.length, 1, 'genuine duplicates must still be dropped');
    assert.equal(calls[0].data.id, 'a');
});

test('a hostile HELLO heartbeat interval is clamped before reaching setInterval', () => {
    const originalSetInterval = globalThis.setInterval;
    const delays = [];
    globalThis.setInterval = (_fn, delay) => { delays.push(delay); return 12345; };
    try {
        WebSocketManager.startHeartbeat(1);          // too small -> tight loop
        WebSocketManager.startHeartbeat(-10);        // negative
        WebSocketManager.startHeartbeat(NaN);        // NaN
        WebSocketManager.startHeartbeat(Infinity);   // infinite
        WebSocketManager.startHeartbeat(1e9);        // huge -> disables zombie check
        WebSocketManager.startHeartbeat('garbage');  // non-numeric
        WebSocketManager.startHeartbeat(45000);      // legitimate value
    } finally {
        globalThis.setInterval = originalSetInterval;
    }

    assert.equal(delays.length, 7);
    delays.slice(0, 6).forEach((d) => {
        assert.ok(
            Number.isFinite(d) && d >= 1000 && d <= 120000,
            `unsafe heartbeat delay ${d} was not clamped into a safe range`
        );
    });
    assert.equal(delays[6], 45000, 'a sane, in-range value must be preserved unchanged');
});

test('a HELLO frame with no payload still identifies instead of throwing', () => {
    reset();
    const originalSetInterval = globalThis.setInterval;
    globalThis.setInterval = () => 12345;
    let identified = 0;
    const originalIdentify = WebSocketManager.identify;
    WebSocketManager.identify = () => { identified += 1; };
    try {
        WebSocketManager.handleMessage({ op: OP.HELLO, d: null });
    } finally {
        globalThis.setInterval = originalSetInterval;
        WebSocketManager.identify = originalIdentify;
    }
    assert.equal(identified, 1, 'identify must run even when HELLO omits its payload');
});

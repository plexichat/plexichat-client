// Regression tests for the bounded JSON.parse memo on the gateway receive path.
//
// Byte-identical frames (HEARTBEAT_ACK, RESUME replays, repeated presence/
// typing frames) used to pay a fresh JSON.parse each time. The memo caches only
// the parsed form; the two receive-boundary guards (unsafe-key stripping and
// snowflake coercion) must still run on EVERY frame, and the cached object must
// never be handed to a handler (so a handler cannot poison a future frame).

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

/** Capture routed DISPATCH payloads without running real handlers. */
function captureDispatches() {
    const calls = [];
    const original = WebSocketManager.routeDispatch;
    WebSocketManager.routeDispatch = (eventType, data) => calls.push({ eventType, data });
    return {
        calls,
        restore: () => { WebSocketManager.routeDispatch = original; },
    };
}

function resetIngress() {
    WebSocketManager.resetParsedFrameCache();
    WebSocketManager.lastAppliedSequence = null;
    WebSocketManager.lastSequence = null;
}

test('identical frames are parsed once, but guards run and copies stay fresh', () => {
    resetIngress();
    const { calls, restore } = captureDispatches();
    const raw = JSON.stringify({
        op: OP.DISPATCH,
        t: 'MESSAGE_CREATE',
        d: {
            id: 123,
            channel_id: 9007199254740992,
            nested: { id: 456, keep: 1 },
        },
    });

    const realParse = JSON.parse;
    let parseCount = 0;
    JSON.parse = function (...args) {
        parseCount += 1;
        return realParse.apply(this, args);
    };
    try {
        for (let i = 0; i < 5; i++) WebSocketManager.handleMessage(raw);
    } finally {
        JSON.parse = realParse;
        restore();
    }

    assert.equal(parseCount, 1, 'JSON.parse must run once for identical frames');
    assert.equal(WebSocketManager.getParsedFrameCacheStats().hits, 4);
    assert.equal(calls.length, 5, 'every frame still routes');
    for (const call of calls) {
        // Snowflake coercion guard ran on every hit (not just the first).
        assert.equal(call.data.id, '123');
        assert.equal(call.data.channel_id, '9007199254740992');
        assert.equal(call.data.nested.id, '456');
        assert.equal(call.data.nested.keep, 1);
    }

    // The dispatched copy is independent of the cached parse: mutating one
    // result must not leak into later identical frames.
    calls[0].data.id = 'MUTATED';
    const cap = captureDispatches();
    try {
        WebSocketManager.handleMessage(raw);
    } finally {
        cap.restore();
    }
    assert.equal(cap.calls[0].data.id, '123', 'a handler mutation cannot poison the memo');
});

test('prototype-pollution guard still strips unsafe keys on memo hits', () => {
    resetIngress();
    const { calls, restore } = captureDispatches();
    // An own `__proto__` key survives JSON.parse; the receive-boundary guard
    // must drop it on the first frame and on every subsequent memo hit.
    const raw = '{"op":0,"t":"MESSAGE_CREATE","d":{' +
        '"id":1,"__proto__":{"evil":true},' +
        '"nested":{"__proto__":{"polluted":1},"ok":2}}}';
    try {
        for (let i = 0; i < 3; i++) WebSocketManager.handleMessage(raw);
    } finally {
        restore();
    }

    assert.equal(calls.length, 3);
    for (const call of calls) {
        const d = call.data;
        assert.equal(Object.getPrototypeOf(d), Object.prototype);
        assert.equal(d.evil, undefined);
        assert.equal(d.id, '1');
        assert.equal(Object.getPrototypeOf(d.nested), Object.prototype);
        assert.equal(d.nested.polluted, undefined);
        assert.equal(d.nested.ok, 2);
    }
});

test('parse cache is a bounded FIFO', () => {
    resetIngress();
    const { restore } = captureDispatches();
    const cap = WebSocketManager.MAX_PARSED_FRAME_CACHE;
    const frame = (i) => JSON.stringify({ op: OP.HEARTBEAT_ACK, d: { i } });
    try {
        for (let i = 0; i < cap + 10; i++) WebSocketManager.handleMessage(frame(i));

        assert.equal(WebSocketManager.parsedFrameCache.size, cap, 'cache never exceeds its cap');
        const newest = frame(cap + 9);
        WebSocketManager.handleMessage(newest);
        assert.equal(WebSocketManager.getParsedFrameCacheStats().hits, 1, 'newest frame is a hit');
        WebSocketManager.handleMessage(frame(0));
        assert.equal(WebSocketManager.getParsedFrameCacheStats().misses, cap + 11,
            'evicted oldest frame is a miss');
    } finally {
        restore();
    }
});

test('oversized and malformed frames bypass the cache', () => {
    resetIngress();
    const oversized = JSON.stringify({
        op: OP.HEARTBEAT_ACK,
        d: 'x'.repeat(WebSocketManager.MAX_PARSED_FRAME_CACHE_BYTES + 1),
    });
    assert.ok(oversized.length > WebSocketManager.MAX_PARSED_FRAME_CACHE_BYTES);
    WebSocketManager.handleMessage(oversized);
    WebSocketManager.handleMessage(oversized);
    assert.equal(WebSocketManager.parsedFrameCache.size, 0, 'oversized frames are not cached');
    assert.equal(WebSocketManager.getParsedFrameCacheStats().misses, 0);

    const errors = [];
    const realError = console.error;
    console.error = (...args) => errors.push(args);
    try {
        WebSocketManager.onMessage({ data: '{"op":' });
    } finally {
        console.error = realError;
    }
    assert.equal(errors.length, 1, 'a malformed frame is reported once');
    assert.equal(WebSocketManager.parsedFrameCache.size, 0, 'malformed frames are never cached');
});

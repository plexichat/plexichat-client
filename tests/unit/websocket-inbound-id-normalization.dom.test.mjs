import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// websocket.js uses a Vite-style extensionless relative import
// ('./websocket-dispatch'); teach Node's ESM resolver about it.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// websocket.js touches `window` at import time, so the happy-dom globals must
// exist first.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
const OP = window.WS_OPCODES;

function captureDispatch() {
    const calls = [];
    WebSocketManager.handleDispatch = (eventType, data) => calls.push({ eventType, data });
    return calls;
}

test('inbound ids are normalized to decimal strings before dispatch', () => {
    const calls = captureDispatch();
    WebSocketManager.lastAppliedSequence = null;

    // Numeric ids, including one already past 2**53 (a JS Number).
    WebSocketManager.handleMessage({
        op: OP.DISPATCH,
        t: 'MESSAGE_CREATE',
        s: 1,
        d: {
            id: 123456789,
            channel_id: 9007199254740992,
            author: { id: 9007199254740994, username: 'ada' },
            recipient_ids: [1, 2],
            // A non-id number must keep its numeric shape.
            timestamp: 1700000000000,
            mentions_everyone: false,
        },
    });

    assert.equal(calls.length, 1);
    const d = calls[0].data;
    assert.equal(d.id, '123456789');
    assert.equal(d.channel_id, '9007199254740992');
    assert.equal(d.author.id, '9007199254740994');
    assert.deepEqual(d.recipient_ids, ['1', '2']);
    assert.equal(typeof d.id, 'string');
    // Non-id scalars are preserved.
    assert.equal(d.timestamp, 1700000000000);
    assert.equal(d.mentions_everyone, false);
    assert.equal(d.author.username, 'ada');
});

test('a boolean INVALID_SESSION payload survives normalization', () => {
    // ``d === true`` is a sentinel; the normalizer must not wrap or alter it.
    const calls = {};
    WebSocketManager.scheduleReconnect = () => { calls.reconnected = true; };
    WebSocketManager.handleMessage({ op: OP.INVALID_SESSION, d: true });
    assert.equal(calls.reconnected, true);
});

// Regression guard for the WebSocket receive boundary. Every inbound gateway
// frame used to be deep-copied TWICE — stripUnsafeFrameKeys() followed by
// stringifySnowflakeIds() — even though stringifySnowflakeIds() already drops
// the same prototype-dangerous keys (`__proto__`, `constructor`, `prototype`)
// on every object it copies. On a busy gateway this doubled per-frame
// traversal/allocation work. The boundary now makes one guarded copy; these
// tests prove both the optimization (one enumeration per object) and that the
// security + normalization guarantees are unchanged.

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
const mgr = window.WebSocketManager;
const OP = window.WS_OPCODES;

function reset() {
    mgr.resetEventQueue();
    mgr.lastSequence = null;
    mgr.lastAppliedSequence = null;
}

test('receive boundary deep-copies each frame object exactly once', () => {
    reset();
    mgr.handleDispatch = () => {};

    const frame = {
        op: OP.DISPATCH, s: 1, t: 'GUILD_BAN_ADD',
        d: {
            user_id: 42, guild_id: 7,
            presence: { status: 'online', custom_status: null },
            extra: { a: 1, b: 2 },
        },
    };

    // The removed strip pass enumerated with Object.keys; the surviving
    // snowflake pass enumerates with Object.entries. Counting both primitives
    // observes BOTH passes even though the second walks the first pass's fresh
    // output object, so this fails on the old double-copy code (2 per object).
    const objectNodes = 4; // frame, d, presence, extra
    let enumerations = 0;
    const realKeys = Object.keys;
    const realEntries = Object.entries;
    Object.keys = function (...args) {
        enumerations += 1;
        return realKeys.apply(this, args);
    };
    Object.entries = function (...args) {
        enumerations += 1;
        return realEntries.apply(this, args);
    };
    try {
        mgr.handleMessage(frame);
    } finally {
        Object.keys = realKeys;
        Object.entries = realEntries;
    }

    assert.ok(
        enumerations === objectNodes,
        `each of the ${objectNodes} frame objects is enumerated once ` +
        `(got ${enumerations}; the old double pass produced ${objectNodes * 2})`,
    );
});

test('single pass still neutralizes prototype-poisoned frames', () => {
    reset();
    const calls = [];
    mgr.handleDispatch = (type, data) => calls.push({ type, data });

    // JSON.parse preserves `__proto__` as an OWN key. A frame like this used to
    // inherit op/t from the poison unless BOTH receive-boundary passes dropped
    // it; the surviving snowflake pass must still drop it on its own.
    const frame = JSON.parse(`{
      "op": 0, "s": 1, "t": "GUILD_BAN_ADD",
      "__proto__": { "op": 99, "t": "FORGED", "forged": true },
      "constructor": { "forged": true },
      "prototype": { "forged": true },
      "d": {
        "guild_id": "9007199254740993",
        "user_id": 42,
        "nested": { "__proto__": { "isAdmin": true }, "ok": 1 }
      }
    }`);

    mgr.handleMessage(frame);

    assert.ok(calls.length === 1, 'exactly one dispatch reaches the router');
    assert.ok(
        calls[0].type === 'GUILD_BAN_ADD',
        'the frame\'s own type is used, not a forged inherited type',
    );
    // routeDispatch() forwards the frame's `d` payload to the handler.
    const d = calls[0].data;
    assert.ok(
        Object.getPrototypeOf(d) === Object.prototype,
        'the dispatched payload has a clean Object.prototype',
    );
    assert.ok(d.forged === undefined, 'no inherited "forged" flag');
    assert.ok(
        d.user_id === '42' && d.guild_id === '9007199254740993',
        'ids are still normalized to decimal strings',
    );
    assert.ok(
        d.nested.isAdmin === undefined,
        'nested prototype pollution is dropped too',
    );
    assert.ok(({}).isAdmin === undefined, 'global Object.prototype is untouched');
});

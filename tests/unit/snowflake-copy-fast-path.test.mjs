// Hot-path shape of stringifySnowflakeIds(), the per-frame guarded copy at the
// WebSocket receive boundary. It used to enumerate each object with
// Object.entries (a [key, value] pair allocated per property) and recurse into
// every primitive leaf. The copy now enumerates with Object.keys, reads the
// value once, assigns primitives directly, and classifies id keys from their
// last character. These are scalar/behavioural assertions only: the same
// guarded copy, fewer allocations.

import test from 'node:test';
import assert from 'node:assert/strict';

import { stringifySnowflakeIds, isIdKey } from '../../src/js/snowflakes.js';

test('id-key classification keeps its exact contract', () => {
    for (const key of ['id', 'user_id', 'guild_ids', 'channelId', 'targetIds']) {
        assert.equal(isIdKey(key), true, `${key} is an id key`);
    }
    for (const key of ['__proto__', 'constructor', 'prototype', 'valid', 'grid',
        'content', 'ids', '']) {
        assert.equal(isIdKey(key), false, `${key} is not an id key`);
    }
    // Non-string keys were tolerated before the fast path and must stay so.
    assert.equal(isIdKey(null), false);
    assert.equal(isIdKey(42), false);
    assert.equal(isIdKey({}), false);
});

test('the copy enumerates with Object.keys and never allocates entry pairs', () => {
    const frame = {
        op: 0,
        t: 'MESSAGE_CREATE',
        d: {
            id: 1,
            channel_id: 2,
            author: { id: 3, username: 'alice' },
            attachments: [{ id: 4, filename: 'a.png' }],
        },
    };

    const realEntries = Object.entries;
    let entriesCalls = 0;
    Object.entries = function (...args) {
        entriesCalls += 1;
        return realEntries.apply(this, args);
    };
    let out;
    try {
        out = stringifySnowflakeIds(frame);
    } finally {
        Object.entries = realEntries;
    }

    assert.equal(entriesCalls, 0, 'no [key, value] pair arrays are allocated');
    assert.equal(out.d.id, '1');
    assert.equal(out.d.channel_id, '2');
    assert.equal(out.d.author.id, '3');
    assert.equal(out.d.attachments[0].id, '4');
});

test('every object and array is a fresh copy; scalars are preserved', () => {
    const input = JSON.parse(`{
      "op": 0, "s": 7, "t": "MESSAGE_CREATE",
      "d": {
        "id": 123, "content": "hello", "pinned": false, "count": 3,
        "edited_timestamp": null, "mention_ids": [1, 2], "tags": ["a", "b"],
        "nested": { "user_id": 9, "score": 1.5 }
      }
    }`);
    const out = stringifySnowflakeIds(input);

    assert.notEqual(out, input, 'top level is a copy');
    assert.notEqual(out.d, input.d, 'payload is a copy');
    assert.notEqual(out.d.nested, input.d.nested, 'nested object is a copy');
    assert.notEqual(out.d.mention_ids, input.d.mention_ids, 'id array is a copy');
    assert.notEqual(out.d.tags, input.d.tags, 'plain array is a copy');
    assert.equal(out.op, 0);
    assert.equal(out.s, 7);
    assert.equal(out.t, 'MESSAGE_CREATE');
    assert.equal(out.d.content, 'hello');
    assert.equal(out.d.pinned, false);
    assert.equal(out.d.count, 3, 'non-id numbers are untouched');
    assert.equal(out.d.edited_timestamp, null);
    assert.equal(out.d.nested.score, 1.5);
    assert.deepEqual(out.d.mention_ids, ['1', '2']);
    assert.deepEqual(out.d.tags, ['a', 'b']);
    // The caller's frame is never mutated.
    assert.equal(input.d.id, 123);
    assert.deepEqual(input.d.mention_ids, [1, 2]);
});

test('dump keys are dropped recursively and never reparent a copy', () => {
    const input = JSON.parse(
        '{"__proto__":{"op":0,"t":"READY","isAdmin":true},' +
        '"constructor":{"prototype":{"polluted":true}},' +
        '"prototype":{"polluted":true},' +
        '"d":{"__proto__":{"injected":true},"user_id":9,"list":[{"__proto__":{"x":1},"role_id":7}]}}'
    );
    const out = stringifySnowflakeIds(input);

    assert.equal(Object.getPrototypeOf(out), Object.prototype);
    assert.equal(Object.getPrototypeOf(out.d), Object.prototype);
    assert.equal(Object.getPrototypeOf(out.d.list[0]), Object.prototype);
    for (const obj of [out, out.d, out.d.list[0]]) {
        for (const key of ['__proto__', 'constructor', 'prototype']) {
            assert.equal(Object.prototype.hasOwnProperty.call(obj, key), false);
        }
    }
    assert.equal(out.isAdmin, undefined);
    assert.equal(out.op, undefined);
    assert.equal(out.t, undefined);
    assert.equal(out.d.injected, undefined);
    assert.equal(out.d.list[0].x, undefined);
    assert.equal(out.d.user_id, '9');
    assert.equal(out.d.list[0].role_id, '7');
});

test('primitives pass through unchanged', () => {
    for (const value of [null, undefined, 0, 1, -1.5, 'x', true, false]) {
        assert.equal(stringifySnowflakeIds(value), value);
    }
});

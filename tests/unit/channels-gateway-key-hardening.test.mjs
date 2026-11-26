// Regression: gateway CHANNEL_CREATE / CHANNEL_UPDATE / CHANNEL_DELETE payloads
// carry a server-controlled `server_id` that is used as a key into the plain
// `{}` AppState.channels map. A value matching an inherited Object.prototype
// key ("__proto__", "constructor", "toString", "hasOwnProperty", ...) made the
// truthiness bucket check treat it as an existing array, so the later
// .find()/.findIndex()/.filter() threw and aborted the whole dispatch; a
// "__proto__" assignment could also reparent the map. Reject dangerous keys
// and read/write the bucket only through own-property checks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.renderChannelList = () => {};

await import('../../src/js/channels.js');

const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf'];
const POLLUTING_KEYS = ['__proto__', 'constructor', 'prototype'];

function harness(channels = {}, currentServer = null) {
    globalThis.AppState = { channels, currentServer };
}

test('handleChannelCreate ignores inherited/dangerous server_id keys without throwing', () => {
    for (const key of DANGEROUS_KEYS) {
        const channels = {};
        harness(channels);
        assert.doesNotThrow(
            () => window.handleChannelCreate({ id: 'c1', server_id: key }),
            `CHANNEL_CREATE with server_id=${key} must not abort dispatch`,
        );
        assert.equal(Object.getPrototypeOf(channels), Object.prototype,
            `server_id=${key} must not reparent the channels map`);
        if (POLLUTING_KEYS.includes(key)) {
            assert.equal(Object.prototype.hasOwnProperty.call(channels, key), false,
                `server_id=${key} must not become an own key`);
        }
    }
    assert.equal({}.polluted, undefined, 'Object.prototype must remain untouched');
});

test('handleChannelUpdate / handleChannelDelete ignore inherited/dangerous keys without throwing', () => {
    for (const key of DANGEROUS_KEYS) {
        harness({ s1: [{ id: 'c1' }] }, { id: 's1' });
        assert.doesNotThrow(
            () => window.handleChannelUpdate({ id: 'c1', server_id: key, name: 'x' }),
            `CHANNEL_UPDATE with server_id=${key} must not abort dispatch`,
        );
        assert.doesNotThrow(
            () => window.handleChannelDelete({ id: 'c1', server_id: key }),
            `CHANNEL_DELETE with server_id=${key} must not abort dispatch`,
        );
    }
});

test('legitimate server ids still create, update and delete channels', () => {
    const channels = {};
    harness(channels, { id: 's1' });

    window.handleChannelCreate({ id: 'c1', name: 'general', server_id: 's1' });
    assert.equal(channels.s1.length, 1, 'a real server id still gets a bucket');
    assert.equal(channels.s1[0].name, 'general');

    window.handleChannelUpdate({ id: 'c1', name: 'renamed', server_id: 's1' });
    assert.equal(channels.s1[0].name, 'renamed', 'real updates still apply');

    // Duplicate create must stay a no-op (dedup preserved by the fix).
    window.handleChannelCreate({ id: 'c1', name: 'again', server_id: 's1' });
    assert.equal(channels.s1.length, 1, 'duplicate create still dedups');

    window.handleChannelDelete({ id: 'c1', server_id: 's1' });
    assert.equal(channels.s1.length, 0, 'real deletes still apply');
});

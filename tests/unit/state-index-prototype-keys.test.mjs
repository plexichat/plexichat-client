// Regression: AppState's per-server/per-channel maps are plain `{}` objects, and
// the container key comes from gateway payloads (server_id / channel_id). The
// Map-backed EntityIndex used `grouped[containerKey]` to pick a bucket, so an id
// colliding with an Object.prototype key ("__proto__", "constructor",
// "toString", ...) resolved to an inherited, non-array value — the following
// `.findIndex()`/`.push()` threw and stranded the index (remotely triggerable
// DoS). Worse, `grouped['__proto__'] = []` invoked the inherited setter and
// reparented the whole state map instead of creating an own bucket.
//
// Bucket creation/read must use an own-property check plus defineProperty so no
// container id can consult or mutate the prototype chain.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/state.js');
const { AppState } = window;
const StateIndex = window.StateIndex;

const COLLIDING_KEYS = [
    '__proto__', 'constructor', 'prototype', 'toString',
    'hasOwnProperty', 'valueOf', '__defineGetter__',
];

function freshMaps() {
    AppState.channels = {};
    AppState.members = {};
    AppState.messages = {};
    StateIndex.rebuildStateIndexes();
}

test('server-supplied container ids cannot hit inherited buckets or reparent state maps', () => {
    for (const key of COLLIDING_KEYS) {
        freshMaps();
        const before = Object.getPrototypeOf(AppState.channels);

        assert.doesNotThrow(
            () => StateIndex.upsertChannel(key, { id: 'c1', name: 'general' }),
            `${key}: upsert must not throw`,
        );

        assert.equal(Object.getPrototypeOf(AppState.channels), before,
            `${key}: the state map prototype was not replaced`);
        assert.equal(Object.prototype.hasOwnProperty.call(AppState.channels, key), true,
            `${key}: a real own bucket was created`);
        assert.ok(Array.isArray(AppState.channels[key]), `${key}: the bucket is an array`);
        assert.equal(AppState.channels[key].length, 1, `${key}: entity was stored`);
        assert.equal(AppState.channels[key][0].id, 'c1');
        assert.equal(StateIndex.getChannelById('c1').name, 'general',
            `${key}: the entity is still indexed`);

        // A second upsert updates the own bucket in place instead of colliding.
        assert.doesNotThrow(
            () => StateIndex.upsertChannel(key, { id: 'c1', name: 'renamed' }),
            `${key}: in-place update must not throw`,
        );
        assert.equal(AppState.channels[key].length, 1,
            `${key}: replace must not grow the bucket`);
        assert.equal(StateIndex.getChannelById('c1').name, 'renamed');

        // Removal resolves the same own bucket, not an inherited member.
        assert.doesNotThrow(() => StateIndex.removeChannelById('c1'),
            `${key}: remove must not throw`);
        assert.equal(AppState.channels[key].length, 0, `${key}: entity removed`);
        assert.equal(StateIndex.getChannelById('c1'), null);

        // A normal container beside a colliding one stays independent.
        StateIndex.upsertChannel('real-server', { id: 'c2', name: 'ok' });
        assert.ok(Array.isArray(AppState.channels['real-server']));
        assert.equal(AppState.channels['real-server'].length, 1);
    }
});

test('messages and members indexes apply the same own-bucket rule', () => {
    for (const key of COLLIDING_KEYS) {
        freshMaps();

        assert.doesNotThrow(() => StateIndex.upsertMessage(key, { id: 'm1', content: 'hi' }),
            `${key}: message upsert must not throw`);
        assert.ok(Array.isArray(AppState.messages[key]), `${key}: message bucket is an array`);
        assert.equal(StateIndex.getMessageById('m1').content, 'hi');

        assert.doesNotThrow(() => StateIndex.upsertUser(key, { user_id: 'u1', username: 'alice' }),
            `${key}: member upsert must not throw`);
        assert.ok(Array.isArray(AppState.members[key]), `${key}: member bucket is an array`);
        assert.equal(StateIndex.getUserById('u1').username, 'alice');
    }
});

test('legitimate containers keep their original behavior', () => {
    freshMaps();
    StateIndex.upsertChannel('s1', { id: 'c1', name: 'general' });
    StateIndex.upsertChannel('s1', { id: 'c2', name: 'random' });
    StateIndex.upsertChannel('s1', { id: 'c1', name: 'renamed' });
    assert.equal(AppState.channels.s1.length, 2);
    assert.equal(StateIndex.getChannelById('c1').name, 'renamed');
    assert.ok(StateIndex.removeChannelById('c2'));
    assert.equal(StateIndex.getChannelById('c2'), null);
});

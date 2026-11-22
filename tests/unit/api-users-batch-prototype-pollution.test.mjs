// Regression: getUsersBatch() builds its `results` object with a bare `{}` and
// writes `results[id] = ...` where `id` is a caller/server-supplied user id.
// JSON.parse keeps prototype-dangerous keys as ordinary own properties, so an
// id of "__proto__" invoked the inherited setter and reparented the RETURNED
// object — inherited keys such as `isAdmin` then looked like real batch
// entries to every caller. "constructor"/"prototype" ids overwrote inherited
// members just as silently.
//
// Dangerous ids must be dropped at this boundary, exactly like the gateway
// receive boundary and the id normalizers do.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://app.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { getUsersBatch } = await import('../../src/js/api/users.js');
const { _setCache } = await import('../../src/js/api/cache.js');

const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'];

function poisonedUser() {
    // JSON.parse keeps "__proto__" as an own key (an object literal would not).
    return JSON.parse(
        '{"__proto__":{"isAdmin":true,"role":"admin"},"id":"attacker",' +
        '"constructor":{"prototype":{"polluted":true}},"prototype":{"polluted":true}}'
    );
}

test('getUsersBatch does not reparent its result with a "__proto__" user id', async () => {
    const before = Object.getPrototypeOf({});
    for (const id of DANGEROUS_KEYS) {
        _setCache(`GET:/users/${id}`, poisonedUser(), 60000);
    }
    _setCache('GET:/users/normal', { id: 'normal', username: 'alice' }, 60000);

    const results = await getUsersBatch([...DANGEROUS_KEYS, 'normal']);

    assert.equal(Object.getPrototypeOf(results), before,
        'the results object kept Object.prototype');
    assert.equal(results.isAdmin, undefined, 'no inherited isAdmin grant');
    assert.equal(results.role, undefined, 'no inherited role');
    assert.equal(results.polluted, undefined, 'no inherited prototype payload');
    for (const key of DANGEROUS_KEYS) {
        assert.equal(Object.prototype.hasOwnProperty.call(results, key), false,
            `${key}: dangerous id was dropped`);
    }
    assert.deepEqual(Object.keys(results), ['normal'], 'only safe ids remain');
    assert.equal(results.normal.username, 'alice', 'legitimate users still resolve');
});

test('getUsersBatch keeps normal numeric ids intact', async () => {
    _setCache('GET:/users/12345', { id: '12345', username: 'bob' }, 60000);
    _setCache('GET:/users/67890', { id: '67890', username: 'carol' }, 60000);
    const results = await getUsersBatch([12345, 67890]);
    assert.deepEqual(Object.keys(results).sort(), ['12345', '67890']);
    assert.equal(results['12345'].username, 'bob');
    assert.equal(results['67890'].username, 'carol');
});

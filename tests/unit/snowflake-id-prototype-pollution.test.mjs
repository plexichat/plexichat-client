import test from 'node:test';
import assert from 'node:assert/strict';

import { stringifySnowflakeIds, isIdKey } from '../../src/js/snowflakes.js';
import { stringifySnowflakeIds as stringifyVoiceSnowflakeIds } from '../../src/js/voice/ids.js';

// JSON.parse keeps prototype-dangerous keys as ordinary *own* properties. A
// gateway/API payload can therefore carry them even though a JS object literal
// would not. The id normalizer copies every key into a fresh `{}`, so without a
// guard `out['__proto__'] = {...}` invokes the inherited setter and reparents
// the normalized frame. The frame is later destructured (op/d/s/t) and its
// payload merged into AppState, so inherited fields can forge a dispatch or
// escalate a permission without ever appearing on the wire payload itself.
function poisonedPayload() {
    return JSON.parse(
        '{"__proto__":{"op":0,"t":"READY","isAdmin":true},' +
        '"constructor":{"prototype":{"polluted":true}},' +
        '"prototype":{"polluted":true},"id":123,"channel_id":456}'
    );
}

function assertNoPollution(out, label) {
    // No attacker-controlled prototype was installed.
    assert.equal(Object.getPrototypeOf(out), Object.prototype, `${label}: prototype unchanged`);
    assert.equal(out.isAdmin, undefined, `${label}: no inherited isAdmin`);
    assert.equal(out.op, undefined, `${label}: no inherited opcode`);
    assert.equal(out.t, undefined, `${label}: no inherited event name`);
    // Dangerous keys are not carried forward either: a downstream
    // Object.assign/merge must not be able to reparent its target with them.
    for (const key of ['__proto__', 'constructor', 'prototype']) {
        assert.equal(
            Object.prototype.hasOwnProperty.call(out, key),
            false,
            `${label}: ${key} was dropped`,
        );
    }
    // The real object never got mutated.
    assert.equal(out.id, '123', `${label}: numeric id normalized to string`);
    assert.equal(out.channel_id, '456', `${label}: *_id normalized to string`);
    assert.deepEqual(Object.keys(out).sort(), ['channel_id', 'id'], `${label}: only safe keys kept`);
}

test('snowflakes.stringifySnowflakeIds drops prototype-polluting keys', () => {
    const input = poisonedPayload();
    const out = stringifySnowflakeIds(input);
    assertNoPollution(out, 'snowflakes');
    // Caller object is untouched.
    assert.equal(Object.getPrototypeOf(input), Object.prototype);
});

test('voice/ids.stringifySnowflakeIds drops prototype-polluting keys', () => {
    const out = stringifyVoiceSnowflakeIds(poisonedPayload());
    assertNoPollution(out, 'voice/ids');
});

test('polluting keys are stripped recursively, not just at the top level', () => {
    const nested = JSON.parse(
        '{"d":{"__proto__":{"injected":true},"user_id":9,"nested":[{"__proto__":{"x":1},"role_id":7}]}}'
    );
    for (const normalize of [stringifySnowflakeIds, stringifyVoiceSnowflakeIds]) {
        const out = normalize(nested);
        assert.equal(out.d.injected, undefined);
        assert.equal(Object.getPrototypeOf(out.d), Object.prototype);
        assert.equal(out.d.user_id, '9');
        assert.equal(out.d.nested[0].role_id, '7');
        assert.equal(Object.getPrototypeOf(out.d.nested[0]), Object.prototype);
        assert.equal(out.d.nested[0].x, undefined);
    }
});

test('id-key detection is unchanged for legitimate and lookalike fields', () => {
    for (const key of ['id', 'user_id', 'guild_ids', 'channelId', 'targetIds']) {
        assert.equal(isIdKey(key), true, `${key} is an id key`);
    }
    for (const key of ['__proto__', 'constructor', 'prototype', 'valid', 'grid']) {
        assert.equal(isIdKey(key), false, `${key} is not an id key`);
    }
});

/**
 * Regression tests for src/js/storage.js boundary hardening.
 *
 * Web storage is hostile input: the area itself can throw on access, a stored
 * JSON value can be malformed or carry prototype-pollution keys, and a
 * caller-supplied validator can be buggy. Every helper must fail closed and
 * none of them may throw out of an init path.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_STORED_VALUE_LENGTH,
  readStorage,
  writeStorage,
  removeStorage,
  readSessionStorage,
  writeSessionStorage,
  removeSessionStorage,
  readJsonStorage,
  writeJsonStorage,
} from '../../src/js/storage.js';

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

function installStorage() {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;
  return { local, session };
}

test('round-trips values and rejects invalid keys on read/write/remove', () => {
  const { local, session } = installStorage();
  assert.equal(writeStorage('k', 'v'), true);
  assert.equal(readStorage('k'), 'v');
  removeStorage('k');
  assert.equal(readStorage('k'), null);
  assert.equal(writeSessionStorage('k', 7), true);
  assert.equal(readSessionStorage('k'), '7');
  removeSessionStorage('k');
  assert.equal(readSessionStorage('k'), null);

  // An object/non-string key must not be coerced into targeting another key.
  assert.equal(readStorage({}, 'fallback'), 'fallback');
  assert.equal(readStorage(null, 'fallback'), 'fallback');
  assert.equal(readStorage('', 'fallback'), 'fallback');
  assert.equal(writeStorage({}, 'v'), false);
  assert.equal(writeStorage('', 'v'), false);
  assert.doesNotThrow(() => removeStorage({}));
  assert.equal(readSessionStorage({}, 'fallback'), 'fallback');
  assert.equal(writeSessionStorage(null, 'v'), false);
  assert.doesNotThrow(() => removeSessionStorage(undefined));
  assert.equal(local.map.size, 0);
  assert.equal(session.map.size, 0);
});

test('blocked storage never throws and refused writes clear the key', () => {
  const blocked = {
    getItem() { throw new Error('storage disabled'); },
    setItem() { throw new Error('storage disabled'); },
    removeItem() { throw new Error('storage disabled'); },
  };
  globalThis.localStorage = blocked;
  globalThis.sessionStorage = blocked;
  assert.equal(readStorage('k', 'fallback'), 'fallback');
  assert.equal(writeStorage('k', 'v'), false);
  assert.doesNotThrow(() => removeStorage('k'));
  assert.equal(readSessionStorage('k', 'fallback'), 'fallback');
  assert.equal(writeSessionStorage('k', 'v'), false);
  assert.doesNotThrow(() => removeSessionStorage('k'));
});

test('oversized values are rejected before reaching storage', () => {
  const { local, session } = installStorage();
  const huge = 'x'.repeat(MAX_STORED_VALUE_LENGTH + 1);
  assert.equal(writeStorage('k', huge), false);
  assert.equal(writeSessionStorage('k', huge), false);
  assert.equal(local.map.size, 0);
  assert.equal(session.map.size, 0);
  local.setItem('k', huge);
  session.setItem('k', huge);
  assert.equal(readStorage('k', 'fallback'), 'fallback');
  assert.equal(readSessionStorage('k', 'fallback'), 'fallback');
  assert.equal(local.map.has('k'), false);
  assert.equal(session.map.has('k'), false);
});

test('readJsonStorage contains a validator that throws and drops the key', () => {
  const { local } = installStorage();
  local.setItem('k', JSON.stringify({ a: 1 }));
  const fallback = { fallback: true };
  let result;
  assert.doesNotThrow(() => {
    result = readJsonStorage('k', () => { throw new Error('buggy validator'); }, fallback);
  });
  assert.equal(result, fallback);
  assert.equal(local.map.has('k'), false);
});

test('writeJsonStorage contains a validator that throws and stores nothing', () => {
  const { local } = installStorage();
  local.setItem('k', JSON.stringify({ old: 1 }));
  assert.doesNotThrow(() => {
    assert.equal(writeJsonStorage('k', { a: 1 }, () => { throw new Error('buggy validator'); }), false);
  });
  assert.equal(local.map.has('k'), false);
});

test('valid JSON still round-trips with a passing validator', () => {
  const { local } = installStorage();
  local.setItem('k', '{"n":2}');
  assert.deepEqual(readJsonStorage('k', (value) => value && value.n === 2, { fallback: true }), { n: 2 });
  assert.equal(writeJsonStorage('k', { n: 3 }, (value) => value.n === 3), true);
  assert.deepEqual(JSON.parse(local.getItem('k')), { n: 3 });
});

test('readJsonStorage rejects __proto__ payloads without polluting prototypes', () => {
  const { local } = installStorage();
  local.setItem('k', '{"__proto__":{"polluted":true},"ok":1}');
  const fallback = { fallback: true };
  assert.equal(readJsonStorage('k', null, fallback), fallback);
  assert.equal(local.map.has('k'), false);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal({}.polluted, undefined);
});

test('readJsonStorage rejects nested constructor/prototype payloads', () => {
  const { local } = installStorage();
  local.setItem('k', '{"a":{"constructor":{"prototype":{"polluted":true}}}}');
  assert.equal(readJsonStorage('k', null, 'bad'), 'bad');
  assert.equal(local.map.has('k'), false);
  assert.equal({}.polluted, undefined);
});

test('a benign string constructor key is not rejected', () => {
  const { local } = installStorage();
  local.setItem('k', '{"constructor":"Foo","n":1}');
  assert.deepEqual(readJsonStorage('k'), { constructor: 'Foo', n: 1 });
});

test('writeJsonStorage refuses prototype-pollution payloads', () => {
  const { local } = installStorage();
  const payload = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.equal(writeJsonStorage('k', payload), false);
  assert.equal(local.map.has('k'), false);
  assert.equal({}.polluted, undefined);
});

test('writeJsonStorage clears a stale key on any refusal', () => {
  const { local } = installStorage();
  local.setItem('k', JSON.stringify({ old: 1 }));
  assert.equal(writeJsonStorage('k', { fresh: 1 }, () => false), false);
  assert.equal(local.map.has('k'), false);
});

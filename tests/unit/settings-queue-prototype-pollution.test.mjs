/**
 * Regression tests for prototype-pollution hardening of the settings
 * coalescing queue in api/settings.js.
 *
 * Setting keys and stored settings objects are untrusted. Bracket assignment
 * into a {} queue/bucket with a "__proto__" key reparents that object, silently
 * drops the write and lets later lookups inherit attacker-chosen values.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const settings = await import('../../src/js/api/settings.js');

test('isSafeCoalesceKey rejects prototype-pollution and malformed keys', () => {
  for (const key of [
    '__proto__', 'constructor', 'prototype', '',
    null, undefined, 123, {}, 'x'.repeat(600),
  ]) {
    assert.equal(settings.isSafeCoalesceKey(key), false, String(key));
  }
  for (const key of ['theme', 'notifications.read_receipts', '_focused_channel']) {
    assert.equal(settings.isSafeCoalesceKey(key), true, key);
  }
});

test('splitMessagingSettings drops unsafe keys without polluting prototypes', () => {
  const payload = JSON.parse(
    '{"__proto__":{"polluted":true},' +
    '"constructor":{"prototype":{"polluted":true}},' +
    '"theme":"dark","read_receipts_enabled":true}',
  );
  const { messaging, kv } = settings.splitMessagingSettings(payload);
  assert.equal(Object.getPrototypeOf(messaging), null);
  assert.equal(Object.getPrototypeOf(kv), null);
  assert.equal(Object.prototype.hasOwnProperty.call(kv, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(kv, 'constructor'), false);
  assert.equal(kv.theme, 'dark');
  assert.equal(messaging.read_receipts_enabled, true);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test('setSetting refuses an unsafe key instead of reparenting the queue', async () => {
  const beforeProto = Object.getPrototypeOf(settings._settingQueue);
  await assert.rejects(
    () => settings.setSetting('__proto__', { polluted: true }),
    /Unsafe setting key/,
  );
  assert.equal(Object.getPrototypeOf(settings._settingQueue), beforeProto);
  assert.equal({}.polluted, undefined);
  assert.equal(settings._settingQueue.polluted, undefined);
});

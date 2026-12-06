// Regression: PlexiCrypto key derivation is slow (PBKDF2). An init() that is
// still in flight when a newer init() or a logout clear() happens must never
// reinstall its stale key/identity. Otherwise cache rows can end up encrypted
// under a previous user's key, which is both a cross-user leak and silent data
// loss. Also assert decrypt() has no plaintext fallback.

import test from 'node:test';
import assert from 'node:assert/strict';

const SALT_PREFIX = 'PlexichatClientSalt:';
const deriveCalls = [];
let gateA;
let resolveDeriveStarted;
const deriveStarted = new Promise((resolve) => { resolveDeriveStarted = resolve; });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const decoder = new TextDecoder();
const xor = (buffer) => Uint8Array.from(new Uint8Array(buffer), (b) => b ^ 0x5a).buffer;

const fakeCrypto = {
  getRandomValues(arr) {
    for (let i = 0; i < arr.length; i += 1) arr[i] = (i + 1) & 0xff;
    return arr;
  },
  subtle: {
    async digest(_algorithm, data) {
      const text = decoder.decode(data);
      let h = 2166136261;
      for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return Uint8Array.of(h & 255, (h >>> 8) & 255, (h >>> 16) & 255, (h >>> 24) & 255).buffer;
    },
    async importKey() {
      return { fake: true };
    },
    deriveKey(algorithm) {
      const userId = decoder.decode(algorithm.salt).slice(SALT_PREFIX.length);
      deriveCalls.push(userId);
      if (userId === 'userA') {
        resolveDeriveStarted();
        return gateA.promise;
      }
      return Promise.resolve({ id: `key-${userId}` });
    },
    async encrypt(_algorithm, _key, data) {
      return xor(data);
    },
    async decrypt(_algorithm, _key, data) {
      return xor(data);
    },
  },
};

Object.defineProperty(globalThis, 'crypto', {
  configurable: true,
  value: fakeCrypto,
});
globalThis.window = globalThis.window || {};
await import('../../src/js/crypto.js');
const PlexiCrypto = globalThis.window.PlexiCrypto;
assert.ok(PlexiCrypto, 'crypto.js registered its global');

const originalConsole = { log: console.log, warn: console.warn, error: console.error };
test.beforeEach(() => {
  deriveCalls.length = 0;
  gateA = deferred();
  PlexiCrypto._key = null;
  PlexiCrypto._userId = null;
  PlexiCrypto._userIdRaw = null;
  PlexiCrypto._tokenHash = null;
  PlexiCrypto._initialized = false;
  PlexiCrypto._warnedMissingCredentials = false;
  PlexiCrypto._warnedRefusal = false;
  PlexiCrypto._initGeneration = 0;
  PlexiCrypto._initChain = Promise.resolve();
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
});
test.after(() => {
  Object.assign(console, originalConsole);
});

test('the last requested identity wins even if an earlier derivation finishes last', async () => {
  const first = PlexiCrypto.init('userA', 'token-A');
  const second = PlexiCrypto.init('userB', 'token-B');

  // A's derivation is the gated one; B is serialized behind it and derives
  // with an immediately resolving key. Without the generation/serialization
  // guard, A would resume last and overwrite B's key.
  gateA.resolve({ id: 'key-userA' });
  const results = await Promise.all([first, second]);

  // The superseded init reports failure (fail-closed) and never even reaches
  // key derivation; only the current identity can claim a ready state.
  assert.deepEqual(results, [false, true]);
  assert.deepEqual(deriveCalls, ['userB'], 'the superseded init never derives a key');
  assert.equal(PlexiCrypto._key.id, 'key-userB', 'the newer identity owns the key');
  assert.equal(PlexiCrypto._userIdRaw, 'userB');
  assert.equal(PlexiCrypto.isReady(), true);
});

test('a logout during derivation cannot revive a stale key', async () => {
  const pending = PlexiCrypto.init('userA', 'token-A');
  await deriveStarted;
  await PlexiCrypto.clear();

  gateA.resolve({ id: 'key-userA' });
  assert.equal(await pending, false, 'the superseded init reports failure');
  assert.equal(PlexiCrypto._key, null);
  assert.equal(PlexiCrypto._initialized, false);
  assert.equal(PlexiCrypto.isReady(), false);

  // A later, valid login still works after the invalidated derivation.
  assert.equal(await PlexiCrypto.init('userB', 'token-B'), true);
  assert.equal(PlexiCrypto._key.id, 'key-userB');
  assert.equal(PlexiCrypto.isReady(), true);
});

test('decrypt fails closed for plaintext and legacy v1 ciphertext', async () => {
  assert.equal(await PlexiCrypto.decrypt('{"content":"plain secret"}'), null);
  assert.equal(await PlexiCrypto.decrypt('ENC:C1:AAAA'), null);
});

test('v2 encrypt/decrypt round-trip still works after initialization', async () => {
  assert.equal(await PlexiCrypto.init('userB', 'token-B'), true);
  const secret = { content: 'at rest secret' };
  const encrypted = await PlexiCrypto.encrypt(secret);
  assert.ok(encrypted.startsWith(PlexiCrypto.ENCRYPTED_PREFIX));
  assert.deepEqual(await PlexiCrypto.decrypt(encrypted), secret);
});

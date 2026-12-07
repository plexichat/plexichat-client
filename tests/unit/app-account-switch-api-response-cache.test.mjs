// A same-tab account switch must not hand the new account the previous
// account's cached, authenticated GET responses. The API response cache key is
// only `METHOD:endpoint` (no account component), so reconcileUserScopedCache —
// the reconciliation point for switches that skip logout's clearSessionState —
// has to drop it. For cookie-only sessions there is no JS-visible bearer token,
// so request()'s token-fingerprint scope guard cannot do this on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const cache = await import('../../src/js/api/cache.js');
const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');

function reset() {
  cache.cancelScheduledPersistentSave();
  cache._cache.clear();
  cache._etagCache.clear();
  localStorage.clear();
}

function seedAliceResponses() {
  cache._setCache('GET:/users/@me', { id: 'user-a', username: 'alice' }, 60000);
  cache._setCache('GET:/users/@me/settings', { theme: 'alice-only' }, 60000);
  cache._setEtagCache('GET:/users/@me', '"alice-etag"');
  cache.cancelScheduledPersistentSave();
}

test('account switch drops cached authenticated API responses but a same-account boot keeps them', () => {
  reset();

  // Establish user A as the active identity (this also resets in-memory state).
  reconcileUserScopedCache('user-a');
  seedAliceResponses();

  // A repeated boot for the SAME account must not needlessly throw away cache.
  reconcileUserScopedCache('user-a');
  assert.equal(
    cache._cache.has('GET:/users/@me'),
    true,
    'same-account boot keeps the cached identity response',
  );

  // A real switch to user B: the endpoint paths are identical, so without an
  // explicit clear the new account is served user A's body from `_cache`.
  localStorage.setItem('plexichat-active-user-id', 'user-a');
  reconcileUserScopedCache('user-b');

  assert.equal(
    cache._cache.has('GET:/users/@me'),
    false,
    'user A identity response must not survive the switch',
  );
  assert.equal(
    cache._cache.has('GET:/users/@me/settings'),
    false,
    'user A settings must not survive the switch',
  );
  assert.equal(
    cache._etagCache.has('GET:/users/@me'),
    false,
    'user A ETag must not survive the switch',
  );

  reset();
});

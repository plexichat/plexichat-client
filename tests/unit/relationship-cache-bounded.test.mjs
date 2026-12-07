/**
 * The relationships snapshot is server/gateway-controlled and used to be
 * written to localStorage verbatim with no bound and no shape check, while
 * every other persisted client list is capped. A hostile or buggy snapshot
 * could therefore grow the stored value without limit, and a poisoned stored
 * value could surface junk rows into AppState.relationships on the next boot.
 *
 * These tests exercise the real cacheRelationships/getCachedRelationships
 * entry points against a happy-dom localStorage, not just the pure helper, so
 * the bound is proved at the storage boundary in both directions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'https://localhost/' });
globalThis.window = browser;
globalThis.document = browser.document;
globalThis.localStorage = browser.localStorage;

const { MAX_CACHED_RELATIONSHIPS, normalizeCachedRelationships } =
  await import('../../src/js/state.js');

function rel(id, extra = {}) {
  return Object.assign({ user_id: String(id), status: 'friend' }, extra);
}

test('normalizeCachedRelationships drops junk rows, dedupes, and caps the list', () => {
  const rows = [
    null,
    'not-an-object',
    42,
    [],
    {},                       // no user_id
    rel('u1'),
    rel('u1'),                // duplicate id
    rel(2),
    rel(''),                  // empty id
  ];
  const out = normalizeCachedRelationships(rows);
  assert.equal(out.length, 2);
  assert.equal(out[0].user_id, 'u1');
  assert.equal(out[1].user_id, '2');

  const huge = Array.from({ length: MAX_CACHED_RELATIONSHIPS + 25 }, (_, i) => rel('u' + i));
  assert.equal(normalizeCachedRelationships(huge).length, MAX_CACHED_RELATIONSHIPS);
  assert.equal(normalizeCachedRelationships({ nope: true }).length, 0);
});

test('cacheRelationships never persists more than the bounded list', async () => {
  localStorage.clear();
  const incoming = Array.from({ length: MAX_CACHED_RELATIONSHIPS + 50 }, (_, i) => rel('big-' + i));

  await window.cacheRelationships(incoming);

  const raw = localStorage.getItem('plexichat_relationships');
  assert.ok(typeof raw === 'string' && raw.length > 0, 'a snapshot was persisted');
  const stored = JSON.parse(raw);
  assert.equal(stored.length, MAX_CACHED_RELATIONSHIPS, 'write path is bounded');
  assert.ok(raw.length < 1024 * 1024, 'stored value cannot grow past a bounded size');
  assert.equal(stored[0].user_id, 'big-0');
  assert.equal(stored[stored.length - 1].user_id, 'big-' + (MAX_CACHED_RELATIONSHIPS - 1));
});

test('getCachedRelationships bounds a poisoned oversized stored value on read', async () => {
  localStorage.clear();
  const poisoned = Array.from({ length: MAX_CACHED_RELATIONSHIPS + 100 }, (_, i) => rel('p' + i));
  poisoned.splice(10, 0, null, 'junk', 7);
  localStorage.setItem('plexichat_relationships', JSON.stringify(poisoned));

  const cached = await window.getCachedRelationships();

  assert.equal(cached.length, MAX_CACHED_RELATIONSHIPS, 'read path is bounded');
  assert.equal(cached.every((r) => r && typeof r === 'object' && !Array.isArray(r)), true,
    'only well-formed relationship rows reach state');
  assert.equal(cached[0].user_id, 'p0');
  assert.equal(new Set(cached.map((r) => r.user_id)).size, MAX_CACHED_RELATIONSHIPS,
    'no duplicate ids survive normalization');
});

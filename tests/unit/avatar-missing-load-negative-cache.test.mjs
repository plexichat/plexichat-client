// A peer with no uploaded avatar is the common case. Before the negative-result
// cache, every render of every element for that peer re-probed the server with
// a fresh Image() (measured: 100 renders -> 100 image loads). A failed load is
// now cached in its own bounded LRU, keyed by the same full safety-checked URL
// as the positive cache. These tests pin the measurable reduction plus the
// invariants that must survive it: bounded growth, no cross-user suppression,
// a fresh probe after an avatar upload (cache-bust) or account switch, and the
// scheme/control-character guard rejecting unsafe URLs before any Image().
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
window.PlexiAPI = undefined;
window.PLEXICHAT_API_URL = 'https://plexichat.example/api/v1';
delete window.AVATAR_CACHE_BUST;

const {
  loadAvatarByUserId,
  loadServerIconByServerId,
  revokeAvatarCaches,
  avatarMissingCache,
  AVATAR_MISSING_CACHE_CAP,
  avatarInflightLoads,
  avatarLoadCache,
} = await import('../../src/js/ui/avatar.js');
const { getAvatarUrl } = await import('../../src/js/ui/media.js');

let images = [];
class FailingImage {
  constructor() {
    this.crossOrigin = null;
    this.onload = null;
    this.onerror = null;
    this._src = null;
    images.push(this);
  }
  set src(value) {
    this._src = value;
    // Synchronous 404: mirrors a missing-avatar response settling in one tick.
    if (typeof this.onerror === 'function') this.onerror();
  }
  get src() { return this._src; }
}
globalThis.Image = FailingImage;

function reset() {
  revokeAvatarCaches();
  images = [];
}

test('failed avatar loads are cached: 100 renders of one peer build 1 Image, not 100', () => {
  reset();
  const el = document.createElement('div');
  const RENDERS = 100;
  for (let i = 0; i < RENDERS; i += 1) loadAvatarByUserId(el, 'no-avatar-user');

  assert.equal(images.length, 1, 'one network probe across all renders');
  assert.equal(avatarInflightLoads.size, 0, 'settled miss leaves no in-flight entry');
  assert.equal(avatarLoadCache.size, 0, 'a failure is not a successful load');
  assert.equal(avatarMissingCache.size, 1, 'the miss is recorded once');
  assert.equal(avatarMissingCache.has(getAvatarUrl('no-avatar-user')), true, 'keyed by full URL');
});

test('negative cache is bounded with LRU eviction', () => {
  reset();
  for (let i = 0; i < AVATAR_MISSING_CACHE_CAP + 20; i += 1) {
    loadAvatarByUserId(document.createElement('div'), `gone-${i}`);
  }
  assert.equal(avatarMissingCache.size, AVATAR_MISSING_CACHE_CAP, 'cap enforced');
  assert.equal(avatarMissingCache.has(getAvatarUrl('gone-0')), false, 'oldest evicted');
  assert.equal(
    avatarMissingCache.has(getAvatarUrl(`gone-${AVATAR_MISSING_CACHE_CAP + 19}`)),
    true,
    'newest retained',
  );

  const before = images.length;
  loadAvatarByUserId(document.createElement('div'), 'gone-0');
  assert.equal(images.length, before + 1, 'an evicted miss is re-probed');
});

test('a miss never suppresses a different user or a different API base', () => {
  reset();
  const el = document.createElement('div');
  loadAvatarByUserId(el, 'victim');
  assert.equal(avatarMissingCache.has(getAvatarUrl('victim')), true);
  assert.equal(avatarMissingCache.has(getAvatarUrl('other')), false, 'distinct id, distinct key');

  loadAvatarByUserId(el, 'other');
  assert.equal(images.length, 2, 'another user is probed independently');

  const original = window.PLEXICHAT_API_URL;
  try {
    window.PLEXICHAT_API_URL = 'https://other.example/api/v1';
    loadAvatarByUserId(el, 'victim');
    assert.equal(images.length, 3, 'a new API base produces a fresh probe');
  } finally {
    window.PLEXICHAT_API_URL = original;
  }
});

test('an avatar upload (cache-bust) produces a new URL and a fresh probe', () => {
  reset();
  const el = document.createElement('div');
  loadAvatarByUserId(el, 'user-b');
  loadAvatarByUserId(el, 'user-b');
  assert.equal(images.length, 1, 'repeat render does not re-probe');

  loadAvatarByUserId(el, 'user-b', 'v2');
  assert.equal(images.length, 2, 'new cache-bust value is re-probed');
  assert.equal(avatarMissingCache.size, 2, 'old and new URL are separate keys');
  assert.equal(avatarMissingCache.has(getAvatarUrl('user-b', 'v2')), true);
});

test('account switch revokes the negative cache and permits a fresh probe', () => {
  reset();
  const el = document.createElement('div');
  loadAvatarByUserId(el, 'user-a');
  assert.equal(avatarMissingCache.size, 1);

  revokeAvatarCaches();
  assert.equal(avatarMissingCache.size, 0, 'previous account state is cleared');
  loadAvatarByUserId(el, 'user-a');
  assert.equal(images.length, 2, 'new account probes again');
});

test('server icons get the same negative caching', () => {
  reset();
  const el = document.createElement('div');
  for (let i = 0; i < 10; i += 1) loadServerIconByServerId(el, 'srv-missing');
  assert.equal(images.length, 1, 'ten renders share one icon probe');
  assert.equal(avatarMissingCache.size, 1);
});

test('unsafe URLs are rejected before Image() and never negative-cached', () => {
  reset();
  const original = window.PLEXICHAT_API_URL;
  try {
    window.PLEXICHAT_API_URL = 'javascript:alert(1)//';
    loadAvatarByUserId(document.createElement('div'), 'victim');
    loadServerIconByServerId(document.createElement('div'), 'victim');
    assert.equal(images.length, 0, 'no Image for a javascript: URL');
    assert.equal(avatarMissingCache.size, 0, 'unsafe URL is not remembered');

    window.PLEXICHAT_API_URL = 'https://plexichat.example/api/v1\u0000/evil';
    loadAvatarByUserId(document.createElement('div'), 'victim');
    assert.equal(images.length, 0, 'no Image for a control-character URL');
    assert.equal(avatarMissingCache.size, 0);
  } finally {
    window.PLEXICHAT_API_URL = original;
  }
});

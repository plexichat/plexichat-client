// Avatar / server-icon image loading is the hottest repeated work in the
// client: every message row and member-list scroll pass re-resolves and loads
// the same URLs. This pins the bounded LRU + in-flight dedup keyed by the full
// (safety-checked) URL, and the two properties that must survive it:
//   * the scheme / control-character safety gate still rejects hostile URLs
//     before any Image() is constructed or cached, and
//   * an account switch revokes loaded + in-flight state, so a stale load can
//     never repaint an element or repopulate the cache for the new account.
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
  renderAvatar,
  avatarLoadCache,
  AVATAR_LOAD_CACHE_CAP,
  avatarInflightLoads,
  AVATAR_INFLIGHT_CACHE_CAP,
  revokeAvatarCaches,
  avatarColorCache,
  avatarInitialsCache,
} = await import('../../src/js/ui/avatar.js');

// Controllable Image: records each construction and lets the test settle the
// load explicitly, so the in-flight window is observable.
let images = [];
class ControlledImage {
  constructor() {
    this.crossOrigin = null;
    this.onload = null;
    this.onerror = null;
    this._src = null;
    images.push(this);
  }
  set src(value) { this._src = value; }
  get src() { return this._src; }
  succeed() { if (typeof this.onload === 'function') this.onload(); }
  fail() { if (typeof this.onerror === 'function') this.onerror(); }
}
globalThis.Image = ControlledImage;

function reset() {
  revokeAvatarCaches();
  images = [];
}

test('in-flight loads dedupe by full URL and every waiter is applied on settle', () => {
  reset();
  const elA = document.createElement('div');
  const elB = document.createElement('div');
  const elC = document.createElement('img');

  loadAvatarByUserId(elA, 'user-1');
  loadAvatarByUserId(elB, 'user-1');
  loadAvatarByUserId(elC, 'user-1');

  assert.equal(images.length, 1, 'three render passes share one Image');
  assert.equal(avatarInflightLoads.size, 1, 'one in-flight entry');
  const key = [...avatarInflightLoads.keys()][0];
  assert.equal(key, images[0].src, 'keyed by the full URL used as img.src');

  images[0].succeed();
  assert.equal(avatarInflightLoads.size, 0, 'in-flight entry removed on settle');
  assert.equal(avatarLoadCache.has(key), true, 'URL recorded in the loaded LRU');
  assert.match(elA.style.backgroundImage, /user-1/, 'div A was painted');
  assert.match(elB.style.backgroundImage, /user-1/, 'div B was painted');
  assert.equal(elC.getAttribute('src'), key, 'img element was painted');
});

test('all avatar/icon loaders share the dedup cache', () => {
  reset();
  renderAvatar(document.createElement('div'), { id: 'u-1', username: 'alice' });
  loadAvatarByUserId(document.createElement('div'), 'u-1');
  assert.equal(images.length, 1, 'renderAvatar and loadAvatarByUserId share one Image');

  loadServerIconByServerId(document.createElement('div'), 'srv-1');
  loadServerIconByServerId(document.createElement('div'), 'srv-1');
  assert.equal(images.length, 2, 'two server-icon passes share one Image');
  assert.equal(avatarInflightLoads.size, 2, 'avatar and icon URLs are distinct keys');
});

test('both the loaded LRU and the in-flight map stay bounded', () => {
  reset();
  for (let i = 0; i < AVATAR_LOAD_CACHE_CAP + 20; i += 1) {
    loadAvatarByUserId(document.createElement('div'), `u-${i}`);
    images[images.length - 1].succeed();
  }
  assert.equal(avatarLoadCache.size, AVATAR_LOAD_CACHE_CAP, 'loaded LRU cap enforced');

  reset();
  for (let i = 0; i < AVATAR_INFLIGHT_CACHE_CAP + 20; i += 1) {
    loadAvatarByUserId(document.createElement('div'), `p-${i}`);
  }
  assert.equal(
    avatarInflightLoads.size,
    AVATAR_INFLIGHT_CACHE_CAP,
    'in-flight map cap enforced',
  );
});

test('scheme and control-character safety gates reject URLs before Image()', () => {
  reset();
  const original = window.PLEXICHAT_API_URL;
  try {
    window.PLEXICHAT_API_URL = 'javascript:alert(1)//';
    loadAvatarByUserId(document.createElement('div'), 'victim');
    loadServerIconByServerId(document.createElement('div'), 'victim');
    assert.equal(images.length, 0, 'javascript: URLs never reach Image()');
    assert.equal(avatarInflightLoads.size, 0, 'nothing cached for an unsafe URL');
    assert.equal(avatarLoadCache.size, 0);

    window.PLEXICHAT_API_URL = 'https://plexichat.example/api/v1\u0000/evil';
    loadAvatarByUserId(document.createElement('div'), 'victim');
    assert.equal(images.length, 0, 'control-character URL never reaches Image()');

    window.PLEXICHAT_API_URL = 'data:image/svg+xml,<svg onload=alert(1)>';
    loadAvatarByUserId(document.createElement('div'), 'victim');
    assert.equal(images.length, 0, 'data: URL never reaches Image()');
  } finally {
    window.PLEXICHAT_API_URL = original;
  }
  assert.equal(avatarInflightLoads.size, 0);
  assert.equal(avatarLoadCache.size, 0);
});

test('account switch revokes caches and blocks stale in-flight callbacks', () => {
  reset();
  const oldEl = document.createElement('div');
  oldEl.innerHTML = '<span class="avatar-initials">A</span>';
  loadAvatarByUserId(oldEl, 'user-A');
  const staleImg = images[0];
  assert.equal(avatarInflightLoads.size, 1, 'load is in flight before the switch');

  // Another account signs in on this tab.
  revokeAvatarCaches();
  assert.equal(avatarInflightLoads.size, 0, 'in-flight map cleared');
  assert.equal(avatarLoadCache.size, 0, 'loaded LRU cleared');
  assert.equal(avatarColorCache.size, 0);
  assert.equal(avatarInitialsCache.size, 0);
  assert.equal(staleImg.onload, null, 'stale handlers detached');

  // The previous account's image settles *after* the switch: it must neither
  // repaint the old element nor repopulate the new account's caches.
  staleImg.fail();
  staleImg.succeed();
  assert.equal(avatarLoadCache.size, 0, 'stale load did not repopulate the cache');
  assert.equal(oldEl.style.backgroundImage, '', 'stale load did not paint the element');
  assert.match(
    oldEl.querySelector('.avatar-initials').style.display || 'inline',
    /^(|inline)$/,
    'initials were not hidden by a stale load',
  );

  // A fresh load under the new account works and is deduped on its own.
  loadAvatarByUserId(document.createElement('div'), 'user-A');
  assert.equal(images.length, 2, 'new account constructs a fresh Image');
  assert.equal(avatarInflightLoads.size, 1);
});

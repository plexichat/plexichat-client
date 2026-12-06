// Avatar/media URL construction and the avatar-load memo are both fed by data
// that ultimately comes from API responses and gateway payloads. Two failure
// modes are pinned here:
//   1. An unencoded id (or cache-bust value) must not be able to reshape the
//      generated URL into a path-traversal / extra-query / fragment injection.
//   2. The "already loaded" memo must be bounded; it is touched on every
//      message/member render and a flood of distinct ids must not grow it
//      without limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
window.PlexiAPI = undefined;
window.PLEXICHAT_API_URL = 'https://plexichat.example/api/v1';
delete window.AVATAR_CACHE_BUST;

const { getAvatarUrl, getServerIconUrl } = await import('../../src/js/ui/media.js');
const {
  loadAvatarByUserId,
  avatarLoadCache,
  AVATAR_LOAD_CACHE_CAP,
} = await import('../../src/js/ui/avatar.js');

// A synchronous fake Image: assigning `src` immediately fires onload, which is
// where loadAvatarByUserId records the URL in its memo.
function withFakeImage(fn) {
  const RealImage = globalThis.Image;
  globalThis.Image = class {
    set src(value) {
      this._src = value;
      if (typeof this.onload === 'function') this.onload();
    }
    get src() {
      return this._src;
    }
  };
  try {
    fn();
  } finally {
    globalThis.Image = RealImage;
  }
}

test('getAvatarUrl encodes an untrusted id as a single path segment', () => {
  const id = '1/../../admin?x=1#frag';
  const url = getAvatarUrl(id);
  const parsed = new URL(url);

  assert.equal(parsed.origin, 'https://plexichat.example');
  assert.equal(parsed.pathname, `/api/v1/avatars/users/${encodeURIComponent(id)}`);
  assert.equal(parsed.search, '', 'no injected query string');
  assert.equal(parsed.hash, '', 'no injected fragment');
  assert.ok(!url.includes('../'), 'no path-traversal sequences survive');
  assert.equal(decodeURIComponent(parsed.pathname.split('/').pop()), id);
});

test('getServerIconUrl encodes an untrusted server id as a single path segment', () => {
  const id = 's/../../users/victim?x=1';
  const url = getServerIconUrl(id);
  const parsed = new URL(url);

  assert.equal(parsed.pathname, `/api/v1/avatars/servers/${encodeURIComponent(id)}`);
  assert.equal(parsed.search, '');
  assert.equal(parsed.hash, '');
  assert.equal(decodeURIComponent(parsed.pathname.split('/').pop()), id);
});

test('cache-bust values cannot inject query parameters or fragments', () => {
  const injected = '9&admin=1#frag';
  const parsed = new URL(getAvatarUrl('123', injected));
  const keys = [...parsed.searchParams.keys()];

  assert.deepEqual(keys, ['v'], 'only the single v parameter exists');
  assert.equal(parsed.searchParams.get('v'), injected);
  assert.equal(parsed.hash, '');

  // Same guard for the globally-set cache buster read when no arg is passed.
  window.AVATAR_CACHE_BUST = '7&x=1#y';
  try {
    const globalParsed = new URL(getAvatarUrl('123'));
    assert.deepEqual([...globalParsed.searchParams.keys()], ['v']);
    assert.equal(globalParsed.hash, '');
  } finally {
    delete window.AVATAR_CACHE_BUST;
  }
});

test('avatar load memo is bounded and evicts least-recently-used entries', () => {
  withFakeImage(() => {
    avatarLoadCache.clear();
    for (let i = 0; i < AVATAR_LOAD_CACHE_CAP + 25; i += 1) {
      loadAvatarByUserId(document.createElement('div'), `user-${i}`);
    }

    assert.equal(avatarLoadCache.size, AVATAR_LOAD_CACHE_CAP, 'entry cap enforced');
    assert.equal(
      avatarLoadCache.has(getAvatarUrl(`user-${AVATAR_LOAD_CACHE_CAP + 24}`)),
      true,
      'newest entry is retained',
    );
    assert.equal(avatarLoadCache.has(getAvatarUrl('user-0')), false, 'oldest entry evicted');
  });
});

test('avatar load memo refreshes recency on hits', () => {
  withFakeImage(() => {
    avatarLoadCache.clear();
    for (let i = 0; i < AVATAR_LOAD_CACHE_CAP; i += 1) {
      loadAvatarByUserId(document.createElement('div'), `r-${i}`);
    }

    // Re-use the oldest entry, pushing it to the most-recent position.
    loadAvatarByUserId(document.createElement('div'), 'r-0');
    // One more distinct avatar should now evict r-1, not the just-touched r-0.
    loadAvatarByUserId(document.createElement('div'), 'r-new');

    assert.equal(avatarLoadCache.size, AVATAR_LOAD_CACHE_CAP);
    assert.equal(avatarLoadCache.has(getAvatarUrl('r-0')), true, 'touched entry survived');
    assert.equal(avatarLoadCache.has(getAvatarUrl('r-1')), false, 'untouched oldest evicted');
  });
});

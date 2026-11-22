// Per-avatar colour/initials derivation runs for every visible member and
// message row on every render. These tests pin the bounded memoization: same
// input -> same output with fewer derivations, different inputs/palettes never
// return stale data, and the CSS-colour allowlist / non-markup initials filter
// still run on every miss so hostile server values stay inert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const {
  getAvatarColor,
  getAvatarInitials,
  avatarColorCache,
  AVATAR_COLOR_CACHE_CAP,
  avatarInitialsCache,
  AVATAR_INITIALS_CACHE_CAP,
} = await import('../../src/js/ui/avatar.js');

const PALETTE = ['#1abc9c', '#3498db', '#e67e22', '#e74c3c', '#9b59b6'];
function setPalette(colors) {
  window.PLEXICHAT_CAPABILITIES = { avatars: { default_colors: colors } };
}

function withEncodeCounter(fn) {
  const RealTextEncoder = globalThis.TextEncoder;
  let encodes = 0;
  globalThis.TextEncoder = class CountingTextEncoder extends RealTextEncoder {
    encode(...args) {
      encodes += 1;
      return super.encode(...args);
    }
  };
  const read = () => encodes;
  try {
    fn(read);
  } finally {
    globalThis.TextEncoder = RealTextEncoder;
  }
}

test('getAvatarColor memoizes: identical colour, fewer djb2 computations', () => {
  setPalette(PALETTE);
  avatarColorCache.clear();
  withEncodeCounter((encodes) => {
    const first = getAvatarColor('alice');
    assert.match(first, /^#[0-9a-fA-F]{3,8}$/);
    assert.equal(encodes(), 1, 'one hash on a miss');

    for (let i = 0; i < 10; i += 1) {
      assert.equal(getAvatarColor('alice'), first, 'identical output on memo hits');
    }
    assert.equal(encodes(), 1, 'no re-hash on memo hits');

    // Normalised seeds share an entry because the derived value only depends
    // on the trimmed, lower-cased seed.
    assert.equal(getAvatarColor('  ALICE  '), first);
    assert.equal(encodes(), 1, 'normalised seed hits the same entry');
  });
});

test('colour memo key includes the palette: no stale colour after capability change', () => {
  setPalette(PALETTE);
  avatarColorCache.clear();
  const seed = 'bob';
  const before = getAvatarColor(seed);

  // Change only the palette. Force a different value so a stale hit is visible.
  const replacement = before === '#ff0000' ? '#00ff00' : '#ff0000';
  setPalette([replacement]);
  const after = getAvatarColor(seed);
  assert.equal(after, replacement, 'palette change invalidates the old entry');
  assert.notEqual(after, before);

  setPalette(PALETTE);
  assert.equal(getAvatarColor(seed), before, 'original palette entry is still correct');
});

test('avatar colour memo is bounded and evicts least-recently-used entries', () => {
  setPalette(PALETTE);
  avatarColorCache.clear();
  withEncodeCounter((encodes) => {
    for (let i = 0; i < AVATAR_COLOR_CACHE_CAP + 5; i += 1) {
      getAvatarColor(`seed-${i}`);
    }
    assert.equal(avatarColorCache.size, AVATAR_COLOR_CACHE_CAP, 'entry cap enforced');

    const before = encodes();
    getAvatarColor('seed-0');
    assert.equal(encodes(), before + 1, 'oldest entry was evicted and recomputed');

    const newest = `seed-${AVATAR_COLOR_CACHE_CAP + 4}`;
    const beforeHit = encodes();
    getAvatarColor(newest);
    assert.equal(encodes(), beforeHit, 'newest entry is still a memo hit');
  });
});

test('CSS colour allowlist stays intact on both misses and memo hits', () => {
  setPalette([
    '#fff" onmouseover="alert(1)',
    'url(javascript:alert(1))',
    'expression(alert(1))',
  ]);
  avatarColorCache.clear();
  const hostile = getAvatarColor('mallory');
  assert.equal(hostile, '#4a5568', 'unsafe palette values fall back to the safe colour');
  assert.equal(getAvatarColor('mallory'), hostile, 'cached fallback stays safe');
  assert.doesNotMatch(hostile, /["'<>{}]/, 'no CSS/attribute breakout characters');

  setPalette(['rgba(10, 20, 30, 0.5)', 'hsl(120, 50%, 40%)']);
  const safe = getAvatarColor('mallory');
  assert.match(safe, /^(rgba?|hsla?)\(/, 'valid CSS colours are still allowed');
  assert.equal(getAvatarColor('mallory'), safe);
});

test('getAvatarInitials memoizes markup-safe initials without stale data', () => {
  avatarInitialsCache.clear();
  const hostile = '  <img src=x onerror=alert(1)>Ada  ';
  const first = getAvatarInitials(hostile);
  assert.equal(first, 'IM', 'non-letter markup characters are stripped');
  assert.doesNotMatch(first, /[<>"'&]/, 'initials never contain markup characters');
  assert.equal(getAvatarInitials(hostile), first, 'identical output on memo hits');
  assert.equal(avatarInitialsCache.size, 1);

  assert.equal(getAvatarInitials('Bob'), 'BO');
  assert.notEqual(getAvatarInitials('Bob'), first, 'different usernames never share an entry');

  avatarInitialsCache.clear();
  assert.equal(getAvatarInitials(hostile), first, 'recomputation is deterministic after eviction');
});

test('initials memo is bounded', () => {
  avatarInitialsCache.clear();
  for (let i = 0; i < AVATAR_INITIALS_CACHE_CAP + 10; i += 1) {
    getAvatarInitials(`user-${i}`);
  }
  assert.equal(avatarInitialsCache.size, AVATAR_INITIALS_CACHE_CAP, 'entry cap enforced');
  assert.equal(getAvatarInitials(`user-${AVATAR_INITIALS_CACHE_CAP + 9}`), 'US');
});

// The friends sidebar rebuilds one row per relationship on every presence /
// relationship burst, re-deriving presence state, user-id palette indices,
// escaped names and initials, and parsed avatar URLs for the same values over
// and over. These tests pin the bounded memoization added to render-safety.js:
// same input -> identical output with fewer underlying computations, every
// relevant input in the key (so no stale data), all caches entry-capped, and
// the escaping / allowlist guards intact on both misses and memo hits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { escapeHtml } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;

// render-safety.js calls the avatar helpers as loose globals.
globalThis.getAvatarColor = () => '#5865f2';
let initialsModel = (name) =>
    String(name).trim().replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?';
globalThis.getAvatarInitials = (name) => initialsModel(name);

const {
  RENDER_SAFETY_CACHE_CAP,
  presenceCache,
  userIdNumberCache,
  initialsCache,
  htmlTextCache,
  avatarUrlCache,
  safePresence,
  safeUserIdNumber,
  safeAvatarColor,
  safeInitials,
  safeHtmlText,
  safeAvatarUrl,
} = await import('../../src/js/friends/lists/render-safety.js');

function clearCaches() {
  presenceCache.clear();
  userIdNumberCache.clear();
  initialsCache.clear();
  htmlTextCache.clear();
  avatarUrlCache.clear();
}

// The escaping helpers now use the canonical static imports from ui/sanitize.js
// instead of the writable `window.escapeHtml` bridge. Assert that property by
// clobbering the bridge to an identity function and checking the escaping still
// happens (a strictly stronger security assertion than counting bridge calls).
function withClobberedEscapeBridge(fn) {
  const real = window.escapeHtml;
  window.escapeHtml = (value) => String(value ?? '');
  try {
    fn();
  } finally {
    window.escapeHtml = real;
  }
}

function countUrlParses(fn) {
  const RealURL = globalThis.URL;
  let calls = 0;
  globalThis.URL = class CountingURL extends RealURL {
    constructor(...args) {
      super(...args);
      calls += 1;
    }
  };
  try {
    fn(() => calls);
  } finally {
    globalThis.URL = RealURL;
  }
}

test('memoized derivations return identical output with fewer computations', () => {
  clearCaches();

  const firstInitials = safeInitials('Ada Lovelace');
  assert.equal(firstInitials, 'AD');
  for (let i = 0; i < 10; i += 1) {
    assert.equal(safeInitials('Ada Lovelace'), firstInitials, 'identical output on memo hits');
  }

  const firstText = safeHtmlText('  <img src=x onerror=alert(1)>  ');
  assert.equal(firstText, escapeHtml('  <img src=x onerror=alert(1)>  '));
  for (let i = 0; i < 10; i += 1) {
    assert.equal(safeHtmlText('  <img src=x onerror=alert(1)>  '), firstText);
  }

  // A clobbered bridge must not change the output of either escaper.
  withClobberedEscapeBridge(() => {
    clearCaches();
    const payload = '"><svg onload=alert(1)>';
    assert.equal(safeHtmlText(payload), escapeHtml(payload));
    assert.equal(safeHtmlText(payload), escapeHtml(payload), 'clobbered bridge still escaped on a hit');
  });

  countUrlParses((calls) => {
    const first = safeAvatarUrl('https://cdn.example/a.png', 'https://plexichat.example');
    assert.equal(first, 'https://cdn.example/a.png');
    assert.equal(calls(), 1, 'URL parsed once on a miss');
    for (let i = 0; i < 10; i += 1) {
      assert.equal(
        safeAvatarUrl('https://cdn.example/a.png', 'https://plexichat.example'),
        first,
        'identical output on memo hits',
      );
    }
    assert.equal(calls(), 1, 'no re-parse on memo hits');
  });

  // Pure derived data is memoized too; repeat calls stay identical.
  assert.equal(safePresence(' DND '), 'dnd');
  assert.equal(safePresence(' DND '), 'dnd');
  assert.equal(safeUserIdNumber('123456789123456'), safeUserIdNumber('123456789123456'));
});

test('keys include every relevant input: no stale data after input changes', () => {
  clearCaches();

  // Avatar URL cache key includes the base origin, not just the raw value.
  assert.equal(safeAvatarUrl('/avatar.png', 'https://a.example'), 'https://a.example/avatar.png');
  assert.equal(safeAvatarUrl('/avatar.png', 'https://b.example'), 'https://b.example/avatar.png');
  assert.equal(
    safeAvatarUrl('/avatar.png', 'https://a.example'),
    'https://a.example/avatar.png',
    'original entry is still correct after an interleaved different origin',
  );

  // Presence / id / name keys are per input.
  assert.equal(safePresence('online'), 'online');
  assert.equal(safePresence('not-a-state'), 'offline');
  assert.notEqual(safeUserIdNumber('123'), safeUserIdNumber('124'));
  assert.notEqual(safeInitials('Ada'), safeInitials('Bob'));

  // safeAvatarColor delegates to the palette-aware, already-memoized helper;
  // it must not be cached by id alone (a palette change must be visible).
  const original = globalThis.getAvatarColor;
  try {
    globalThis.getAvatarColor = () => '#111111';
    assert.equal(safeAvatarColor('mallory'), '#111111');
    globalThis.getAvatarColor = () => '#222222';
    assert.equal(safeAvatarColor('mallory'), '#222222', 'palette change is not masked by a stale cache');
  } finally {
    globalThis.getAvatarColor = original;
  }
});

test('memo caches are bounded and evict least-recently-used entries', () => {
  clearCaches();
  assert.ok(RENDER_SAFETY_CACHE_CAP > 0);

  countUrlParses((calls) => {
    for (let i = 0; i < RENDER_SAFETY_CACHE_CAP + 5; i += 1) {
      safeAvatarUrl(`https://cdn.example/${i}.png`, 'https://plexichat.example');
    }
    assert.equal(avatarUrlCache.size, RENDER_SAFETY_CACHE_CAP, 'URL cache cap enforced');
    const before = calls();
    safeAvatarUrl('https://cdn.example/0.png', 'https://plexichat.example');
    assert.equal(calls(), before + 1, 'evicted (oldest) entry was recomputed');
    const newest = `https://cdn.example/${RENDER_SAFETY_CACHE_CAP + 4}.png`;
    const beforeHit = calls();
    safeAvatarUrl(newest, 'https://plexichat.example');
    assert.equal(calls(), beforeHit, 'newest entry is still a memo hit');
  });

  for (let i = 0; i < RENDER_SAFETY_CACHE_CAP + 5; i += 1) {
    safePresence(`status-${i}`);
    safeUserIdNumber(`12345${i}`);
    safeInitials(`name-${i}`);
    safeHtmlText(`text-${i}`);
  }
  assert.equal(presenceCache.size, RENDER_SAFETY_CACHE_CAP);
  assert.equal(userIdNumberCache.size, RENDER_SAFETY_CACHE_CAP);
  assert.equal(initialsCache.size, RENDER_SAFETY_CACHE_CAP);
  assert.equal(htmlTextCache.size, RENDER_SAFETY_CACHE_CAP);
});

test('XSS guards still run on misses and are preserved on memo hits', () => {
  clearCaches();

  // Initials are reduced to non-markup characters before being escaped; a
  // hostile helper output must still be escaped and stay escaped on a hit.
  initialsModel = () => '<img src=x onerror=alert(1)>';
  const hostileInitials = safeInitials('mallory');
  assert.equal(hostileInitials, '&lt;img src=x onerror=alert(1)&gt;');
  assert.doesNotMatch(hostileInitials, /[<>"']/);
  assert.equal(safeInitials('mallory'), hostileInitials, 'cached value stays escaped');

  const hostileText = safeHtmlText('"><script>alert(1)</script>');
  assert.equal(hostileText, '&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.doesNotMatch(hostileText, /[<>"']/);
  assert.equal(safeHtmlText('"><script>alert(1)</script>'), hostileText);

  // Presence whitelist turns an attribute-breakout payload into a safe class.
  assert.equal(safePresence('online" style="background:url(javascript:alert(1))'), 'offline');
  assert.equal(safePresence('online" style="background:url(javascript:alert(1))'), 'offline');

  // URL protocol allowlist rejects executable schemes on both miss and hit.
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,<svg onload=alert(1)>',
    'vbscript:msgbox(1)',
  ]) {
    assert.equal(safeAvatarUrl(bad, 'https://plexichat.example'), null, `rejects ${bad}`);
    assert.equal(safeAvatarUrl(bad, 'https://plexichat.example'), null, 'cached rejection stays safe');
  }

  // Double quotes cannot break out of the CSS url("...") string, and a
  // legitimate http(s) URL is still allowed through unchanged.
  const quoted = safeAvatarUrl('https://cdn.example/a"onerror="alert(1).png', 'https://plexichat.example');
  assert.equal(quoted, 'https://cdn.example/a%22onerror=%22alert(1).png');
  assert.doesNotMatch(quoted, /"/);
  assert.equal(
    safeAvatarUrl('https://cdn.example/a"onerror="alert(1).png', 'https://plexichat.example'),
    quoted,
  );
  assert.equal(
    safeAvatarUrl('https://cdn.example/ok.png', 'https://plexichat.example'),
    'https://cdn.example/ok.png',
    'safe URLs are not weakened',
  );
});

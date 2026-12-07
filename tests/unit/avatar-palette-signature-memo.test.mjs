// BEFORE: getAvatarColor() embeds _paletteSignature() in its cache key, and
// that signature ran a full `colors.map(...).join(...)` over the whole palette
// on *every* call -- including the overwhelmingly common colour-cache hit.
// Rendering a channel/member list calls getAvatarColor once per visible avatar
// on every pass, so the same stable palette was re-stringified hundreds of
// times per render for no benefit.
//
// AFTER: the signature is memoized per palette array identity (WeakMap). The
// palette is replaced wholesale by ui/capabilities.js on a refresh, never
// mutated in place, so a new array yields a fresh signature and a stale colour
// can never be served. The CSS allowlist still runs on every colour miss.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { getAvatarColor, avatarColorCache } = await import('../../src/js/ui/avatar.js');

function setPalette(colors) {
  window.PLEXICHAT_CAPABILITIES = { avatars: { default_colors: colors } };
}

/** A palette whose `.map` call count we can observe (signature builds). */
function countingPalette(values) {
  const colors = values.slice();
  let builds = 0;
  const realMap = colors.map;
  colors.map = function countedMap(...args) {
    builds += 1;
    return realMap.apply(this, args);
  };
  return { colors, builds: () => builds };
}

test('palette signature is built once per palette array, not per avatar', () => {
  const palette = countingPalette(['#1abc9c', '#3498db', '#e67e22']);
  setPalette(palette.colors);
  avatarColorCache.clear();

  getAvatarColor('alice');
  assert.equal(palette.builds(), 1, 'one signature build on first use');

  // Distinct seeds are distinct colour-cache entries, but share one palette.
  for (const seed of ['bob', 'carol', 'dave', 'erin']) getAvatarColor(seed);
  assert.equal(palette.builds(), 1, 'distinct seeds reuse the same signature');

  // A warm colour-cache hit must not rebuild the signature either.
  getAvatarColor('alice');
  assert.equal(palette.builds(), 1);
});

test('capability refresh with a new palette array cannot serve a stale colour', () => {
  const first = countingPalette(['#ff0000']);
  setPalette(first.colors);
  avatarColorCache.clear();
  assert.equal(getAvatarColor('mallory'), '#ff0000');

  const second = countingPalette(['#00ff00']);
  setPalette(second.colors);
  assert.equal(getAvatarColor('mallory'), '#00ff00', 'new palette array -> new signature -> correct colour');
  assert.equal(second.builds(), 1, 'the new palette builds its own signature');

  // Returning to the original array resolves correctly from the WeakMap entry.
  setPalette(first.colors);
  assert.equal(getAvatarColor('mallory'), '#ff0000');
  assert.equal(first.builds(), 1, 'original palette signature reused, not rebuilt');
});

test('an in-place palette length change invalidates the cached signature', () => {
  const palette = countingPalette(['#111111']);
  setPalette(palette.colors);
  avatarColorCache.clear();
  getAvatarColor('seed');
  assert.equal(palette.builds(), 1);

  palette.colors.push('#222222');
  getAvatarColor('seed');
  assert.equal(palette.builds(), 2, 'length change forces a signature rebuild');
});

test('CSS allowlist still rejects hostile palette values on a miss', () => {
  const palette = countingPalette(['#fff" onmouseover="alert(1)']);
  setPalette(palette.colors);
  avatarColorCache.clear();
  const color = getAvatarColor('mallory');
  assert.equal(color, '#4a5568', 'unsafe palette value falls back to the safe colour');
  assert.doesNotMatch(color, /["'<>{}]/, 'no CSS/attribute breakout characters');
});

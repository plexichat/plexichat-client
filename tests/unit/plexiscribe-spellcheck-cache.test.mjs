// Regression suite for the bounded, (word, max)-keyed suggestion memo in
// src/js/plexiscribe/spellcheck.js.
//
// Before: `const CACHE = new Map()` was unbounded and keyed only by the
// normalized word. A long document full of unique misspellings grew it without
// limit, and `suggest(word, max)` returned the first `max` it ever computed for
// that word - a later call with a different `max` got a stale array.
//
// After: an insertion-ordered LRU capped at SUGGEST_CACHE_CAP plus a max-aware
// key. Repeated keystroke bursts still hit the memo, but memory is bounded and
// no call can observe another call's stale suggestion count. The normalization
// / skipToken guards stay outside the memo, and the dictionary is static, so
// no per-user or hostile-HTML data is ever cached or rendered by this module.
//
// Counts only (no wall-clock timing) so the suite stays deterministic.

import test from 'node:test';
import assert from 'node:assert/strict';

const {
  suggest,
  spellcheckText,
  SUGGEST_CACHE_CAP,
  getSpellcheckCacheStats,
  clearSpellcheckCache,
} = await import('../../src/js/plexiscribe/spellcheck.js');

// spellcheck normalizes with /[^a-z']/g, so generated keys must be letters only
// (digits would be stripped and every word would collapse onto one cache key).
function gibberish(i) {
  let suffix = '';
  let n = i;
  do {
    suffix = String.fromCharCode(97 + (n % 26)) + suffix;
    n = Math.floor(n / 26);
  } while (n > 0);
  return `zzq${suffix}`;
}

test('cold and warm suggestions are byte-for-byte identical', () => {
  clearSpellcheckCache();
  const cold = suggest('tst');
  const warm = suggest('tst');
  assert.deepEqual(warm, cold);
  const s = getSpellcheckCacheStats();
  assert.equal(s.misses, 1, 'the first lookup scans the dictionary');
  assert.equal(s.hits, 1, 'the repeat is served from the memo');
});

test('a keystroke burst scans the dictionary once per distinct word', () => {
  clearSpellcheckCache();
  for (let i = 0; i < 50; i += 1) spellcheckText('tst wrold');
  const s = getSpellcheckCacheStats();
  assert.equal(s.misses, 2, 'only the two distinct misspellings are computed');
  assert.equal(s.hits, 98, 'all 98 repeats hit the memo');
  assert.equal(s.size, 2);
});

test('BEFORE/AFTER: a hostile feed of unique words stays capped, not unbounded', () => {
  // Simulate a long editing session full of unique gibberish.
  const words = Array.from({ length: SUGGEST_CACHE_CAP + 200 }, (_, i) => gibberish(i));
  const legacyUnboundedSize = new Set(words).size; // what the old Map grew to

  clearSpellcheckCache();
  for (const word of words) suggest(word);

  const s = getSpellcheckCacheStats();
  assert.equal(s.size, SUGGEST_CACHE_CAP,
    `bounded memo holds ${s.size} entries; the legacy unbounded cache held ${legacyUnboundedSize}`);
  assert.equal(s.misses, words.length, 'every unique word was computed once');
  assert.equal(s.evictions, 200, 'the overflow entries were evicted');
  assert.ok(legacyUnboundedSize > s.size,
    `before: ${legacyUnboundedSize} retained entries; after: ${s.size}`);
});

test('LRU recency keeps a hot word cached while cold words are evicted', () => {
  clearSpellcheckCache();
  const filler = Array.from({ length: SUGGEST_CACHE_CAP }, (_, i) => gibberish(i));
  for (const word of filler) suggest(word);
  const keeper = filler[0];
  suggest(keeper); // hit: refresh recency, move to MRU

  for (let i = 0; i < 5; i += 1) suggest(`zzr${String.fromCharCode(97 + i)}`); // evicts 5 cold entries
  const hitsBefore = getSpellcheckCacheStats().hits;
  suggest(keeper);
  assert.equal(getSpellcheckCacheStats().hits, hitsBefore + 1,
    'the recently used word survived eviction');
});

test('max is part of the key: a different count cannot return a stale array', () => {
  clearSpellcheckCache();
  // 'abuut' is one edit from the dictionary words 'about' and 'but', so it
  // always yields at least one suggestion independent of dictionary coverage.
  const one = suggest('abuut', 1);
  const five = suggest('abuut', 5);
  const many = suggest('abuut', 99);
  assert.equal(one.length, 1);
  assert.ok(five.length >= one.length);
  assert.deepEqual(five.slice(0, one.length), one, 'larger result extends the smaller one');
  assert.ok(many.length >= five.length);
  const s = getSpellcheckCacheStats();
  assert.equal(s.misses, 3, 'each distinct max got its own computation');
  assert.equal(s.size, 3, 'each distinct max got its own cache entry');
});

test('token guards still run outside the memo and hostile words cannot poison it', () => {
  clearSpellcheckCache();
  const flagged = spellcheckText('tst wrold 42 Python <img src=x onerror=alert(1)>').map((r) => r.word);
  assert.ok(flagged.includes('tst'), 'lowercase misspellings are still flagged');
  assert.ok(flagged.includes('wrold'));
  assert.ok(!flagged.includes('42'), 'numeric tokens are still skipped');
  assert.ok(!flagged.includes('Python'), 'capitalized proper nouns are still skipped');

  suggest('__proto__');
  suggest('constructor');
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test('clearSpellcheckCache resets the memo and diagnostics', () => {
  suggest('tst');
  suggest('tst');
  assert.ok(getSpellcheckCacheStats().size > 0);
  clearSpellcheckCache();
  assert.deepEqual(getSpellcheckCacheStats(), {
    size: 0,
    cap: SUGGEST_CACHE_CAP,
    hits: 0,
    misses: 0,
    evictions: 0,
  });
});

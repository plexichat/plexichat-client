// Scalar perf regression: the PlexiScribe spellcheck word-normalization /g
// regex used to be rebuilt once per token of every spellcheckText() call.
// It is now one lazily built, shared expression (separate from the already
// hoisted word-tokenizer regex). Counts/values only -- no DOM, no deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalize,
  spellcheckText,
  getNormalizeRegex,
  clearNormalizeRegex,
  normalizeRegexStats,
} from '../../src/js/plexiscribe/spellcheck.js';

test('normalization regex is built once across many calls', () => {
  clearNormalizeRegex();
  assert.equal(normalizeRegexStats.builds, 0, 'regex starts unbuilt after reset');

  const first = getNormalizeRegex();
  assert.equal(normalizeRegexStats.builds, 1, 'first access builds the regex once');
  assert.equal(first.global, true, 'shared normalizer is a /g expression');

  for (let i = 0; i < 2000; i += 1) {
    normalize("It's a TEST-42!");
  }
  assert.equal(normalizeRegexStats.builds, 1,
    '2000 normalize calls must not rebuild the regex');
  assert.equal(Object.is(getNormalizeRegex(), first), true,
    'the exact same RegExp object is reused');
});

test('spellcheckText reuses the shared regex and keeps output identical', () => {
  clearNormalizeRegex();
  const text = 'the quick brown fox jumped over a lazy dog';
  const a = spellcheckText(text);
  const b = spellcheckText(text);
  assert.deepEqual(a, b, 'repeated spellcheck passes return identical output');
  assert.equal(normalizeRegexStats.builds, 1,
    'many per-token normalizations still build only one regex');
  assert.equal(getNormalizeRegex().lastIndex, 0,
    'lastIndex reset so a global expression cannot leak exec state');
  assert.equal(normalize("It's a TEST-42!"), "it'satest",
    'normalization semantics unchanged by sharing');
});

test('per-call normalization regex construction is gone from committed source', () => {
  const src = readFileSync(new URL('../../src/js/plexiscribe/spellcheck.js', import.meta.url), 'utf8');
  assert.match(src, /let _normalizeRegex = null;/);
  assert.match(src, /_normalizeRegex = \/\[\^a-z'\]\/g;/);
  assert.doesNotMatch(src, /replace\(\/\[\^a-z'\]\/g, ''\)/);
  assert.match(src, /normalizeRegexStats\.builds \+= 1/);
  assert.match(src, /_normalizeRegex\.lastIndex = 0/);
});

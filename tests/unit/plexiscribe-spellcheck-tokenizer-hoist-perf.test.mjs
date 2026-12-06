// Scalar regression for the spellcheck word-token regex hoist (PlexiScribe).
// tokenize() runs for every text node on each proofing scan and every popover
// spell-check, so the /g word regex used to be rebuilt on every call. It is now
// one lazily built, shared expression whose lastIndex is reset on every access.
// Counts/values only -- no DOM, no deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tokenize,
  getTokenizerRegex,
  clearTokenizerRegex,
  tokenizerRegexStats,
} from '../../src/js/plexiscribe/spellcheck.js';

test('word-token regex is built once across many tokenize calls', () => {
  clearTokenizerRegex();
  assert.equal(tokenizerRegexStats.builds, 0, 'regex starts unbuilt after reset');

  const first = getTokenizerRegex();
  assert.equal(tokenizerRegexStats.builds, 1, 'first access builds the regex once');
  assert.equal(first.global, true, 'the shared word tokenizer is a /g expression');

  for (let i = 0; i < 2000; i += 1) {
    tokenize('the quick brown fox jumped over a lazy dog');
  }
  assert.equal(tokenizerRegexStats.builds, 1,
    '2000 tokenizations must not rebuild the regex');
  assert.equal(Object.is(getTokenizerRegex(), first), true,
    'the exact same RegExp object is reused');
});

test('hoisted /g regex keeps tokenize semantics identical and leaves no exec state', () => {
  clearTokenizerRegex();
  const expected = [
    { word: "It's", start: 0, end: 4 },
    { word: 'a', start: 5, end: 6 },
    { word: 'test', start: 7, end: 11 },
    { word: 'really', start: 13, end: 19 },
  ];
  assert.deepEqual(tokenize("It's a test, really!"), expected);
  assert.deepEqual(tokenize("It's a test, really!"), expected,
    'a second scan of the same text returns the same tokens');
  assert.deepEqual(tokenize(''), [], 'empty text tokenizes to nothing');
  assert.deepEqual(tokenize('42 123 !?'), [], 'numeric/punctuation-only text tokenizes to nothing');
  assert.equal(getTokenizerRegex().lastIndex, 0,
    'lastIndex is reset so a global exec loop cannot leak state');
  assert.equal(tokenizerRegexStats.builds, 1,
    'a mixed batch of tokenizations still builds only one regex');
});

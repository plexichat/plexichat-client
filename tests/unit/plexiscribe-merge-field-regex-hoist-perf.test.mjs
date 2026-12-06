// Scalar regression for the PlexiScribe mail-merge field-scanner regex hoist.
// extractFields() runs on every mail-merge preview render (twice per render:
// directly and again inside missingFields()). It used to compile a fresh global
// RegExp on every call; it now reuses one lazily built /g expression whose
// lastIndex is reset on every access. Counts/values only -- no DOM, no diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFields,
  missingFields,
  getMergeFieldRegex,
  clearMergeFieldRegex,
  mergeFieldRegexStats,
} from '../../src/js/plexiscribe/merge.js';

const BODY = 'Hi {{Name}}, {{Age}} and {{Name}} again.';
const EXPECTED = ['Name', 'Age'];

test('field-scanner regex is built once across many extractFields calls', () => {
  clearMergeFieldRegex();
  assert.equal(mergeFieldRegexStats.builds, 0, 'regex starts unbuilt after reset');

  const first = getMergeFieldRegex();
  assert.equal(mergeFieldRegexStats.builds, 1, 'first access builds the regex once');
  assert.equal(first.global, true, 'the shared field scanner is a /g expression');

  for (let i = 0; i < 2000; i += 1) {
    assert.deepEqual(extractFields(BODY), EXPECTED);
  }
  assert.equal(mergeFieldRegexStats.builds, 1,
    '2000 extractFields calls must not rebuild the regex');
  assert.equal(Object.is(getMergeFieldRegex(), first), true,
    'the exact same RegExp object is reused');
});

test('hoisted /g regex leaves no exec state and keeps extraction semantics', () => {
  clearMergeFieldRegex();
  assert.deepEqual(extractFields(BODY), EXPECTED);
  assert.deepEqual(extractFields(BODY), EXPECTED,
    'repeated scans of the same body return the same fields');
  assert.deepEqual(extractFields('{{__proto__}} {{constructor}} {{toString}}'),
    ['__proto__', 'constructor', 'toString'],
    'prototype-like field names are still extracted as plain strings');
  assert.deepEqual(extractFields(''), [], 'empty body extracts nothing');
  assert.deepEqual(extractFields(null), [], 'null body extracts nothing');
  assert.equal(getMergeFieldRegex().lastIndex, 0,
    'lastIndex is reset so the global exec loop cannot leak state');
  assert.equal(mergeFieldRegexStats.builds, 1,
    'a mixed batch still builds only one regex');

  // missingFields() internally calls extractFields() again; both paths share
  // the single scanner without changing validation results.
  assert.deepEqual(missingFields(BODY, [{ Name: 'Ada', Age: '37' }]), [],
    'all extracted fields present in the header');
  assert.deepEqual(missingFields(BODY, [{ Name: 'Ada' }]), ['Age'],
    'missing-field validation is unchanged');
  assert.equal(mergeFieldRegexStats.builds, 1,
    'missingFields() reuses the same scanner');
});

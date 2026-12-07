// Scalar regression for the PlexiSum per-cell detectContentType() regex hoist.
// detectContentType() runs once per rendered cell; its string branch used to
// compile seven fresh RegExp literals on every call. They are now one lazily
// built shared set. Build counts, identity, flags and type results only -- no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  detectContentType,
  getContentTypeRegexes,
  clearContentTypeRegexes,
  contentTypeRegexStats,
} = await import('../../src/js/suite/apps/plexisum/dynamic-format.js');

test('content-type regexes are built once across many cell detections', () => {
  clearContentTypeRegexes();
  assert.equal(contentTypeRegexStats.builds, 0);
  const first = getContentTypeRegexes();
  assert.equal(contentTypeRegexStats.builds, 1);
  // Stateless patterns: no /g, so no lastIndex can leak between cells.
  const keys = Object.keys(first);
  assert.equal(keys.length, 7);
  for (const key of keys) {
    assert.equal(first[key].global, false, `${key} must stay stateless`);
  }

  const values = [
    42, 1500, -3.5, true, null, '', 'hello',
    '$1,200.50', '50%', '-12.5%', '2024-01-15', '1/2/2024',
    '12/31/24', '14:30', '14:30:05', '123', '1.25', '-7',
    'TRUE', 'FALSE', '1,234', '0.5x',
  ];
  for (let i = 0; i < 2000; i += 1) {
    detectContentType(values[i % values.length]);
  }
  assert.equal(contentTypeRegexStats.builds, 1,
    '2000 per-cell detections must not rebuild the regex battery');

  const second = getContentTypeRegexes();
  assert.equal(Object.is(second, first), true);
  for (const key of keys) {
    assert.equal(Object.is(second[key], first[key]), true, `${key} identity stable`);
  }
});

test('shared regexes keep detectContentType results unchanged', () => {
  clearContentTypeRegexes();
  const cases = [
    [42, 'number'], [1500, 'number'], [-3.5, 'number'],
    [true, 'boolean'], [null, 'blank'], ['', 'blank'],
    ['hello', 'text'], ['$1,200.50', 'currency'], ['50%', 'percent'],
    ['-12.5%', 'percent'], ['2024-01-15', 'date'], ['1/2/2024', 'date'],
    ['14:30', 'time'], ['14:30:05', 'time'], ['TRUE', 'boolean'],
    ['FALSE', 'boolean'], ['123', 'number'], ['1.25', 'number'],
  ];
  for (const [value, expected] of cases) {
    assert.equal(detectContentType(value), expected, `type of ${JSON.stringify(value)}`);
    // Repeated detection with a shared regex must be stable (no exec state).
    assert.equal(detectContentType(value), expected);
  }
  assert.equal(contentTypeRegexStats.builds, 1);

  clearContentTypeRegexes();
  assert.equal(contentTypeRegexStats.builds, 0);
  assert.equal(detectContentType('42'), 'number');
  assert.equal(contentTypeRegexStats.builds, 1,
    'cleared cache rebuilds exactly once on next detection');
});

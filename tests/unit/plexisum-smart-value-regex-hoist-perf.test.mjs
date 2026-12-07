// Scalar regression for the PlexiSum per-cell scrub-regex hoist.
// formatSmartValue() runs once per rendered cell; its currency/percent /g
// scrubbers were rebuilt on every string cell. They are now one lazily built
// shared pair whose lastIndex is reset on access. Build counts, identity,
// flags and formatted output only -- no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  formatSmartValue,
  getSmartValueRegexes,
  clearSmartValueRegexes,
  smartValueRegexStats,
} = await import('../../src/js/suite/apps/plexisum/dynamic-format.js');

test('scrub regexes are built once across many cell renders', () => {
  clearSmartValueRegexes();
  assert.equal(smartValueRegexStats.builds, 0);
  const first = getSmartValueRegexes();
  assert.equal(smartValueRegexStats.builds, 1);
  assert.equal(first.currency.global, true);
  assert.equal(first.percent.global, true);
  assert.equal(first.currency.lastIndex, 0);
  assert.equal(first.percent.lastIndex, 0);

  for (let i = 0; i < 2000; i += 1) {
    assert.equal(formatSmartValue('$1,200.50', 'currency'), '$1,200.50');
    assert.equal(formatSmartValue('50%', 'percent'), '50%');
  }
  assert.equal(smartValueRegexStats.builds, 1,
    '2000 currency/percent cell renders must not rebuild the /g scrubbers');
  assert.equal(Object.is(getSmartValueRegexes().currency, first.currency), true);
  assert.equal(Object.is(getSmartValueRegexes().percent, first.percent), true);
});

test('shared scrubbers reset lastIndex and keep formatting unchanged', () => {
  clearSmartValueRegexes();
  assert.equal(formatSmartValue('$1,200.50'), '$1,200.50');
  assert.equal(formatSmartValue('50%'), '50%');
  const re = getSmartValueRegexes();
  assert.ok(re.currency.exec('$1,200'), 'shared currency matcher still matches');
  assert.notEqual(re.currency.lastIndex, 0, 'direct exec advances lastIndex');
  assert.equal(formatSmartValue('$9,876.54', 'currency'), '$9,876.54',
    'scrub is unaffected by a dirty lastIndex');
  assert.equal(re.currency.lastIndex, 0, 'getter reset shared matcher before use');
  assert.ok(re.percent.exec('50%'), 'shared percent matcher still matches');
  assert.equal(formatSmartValue('75%', 'percent'), '75%');
  assert.equal(re.percent.lastIndex, 0);
  assert.equal(smartValueRegexStats.builds, 1);

  clearSmartValueRegexes();
  assert.equal(smartValueRegexStats.builds, 0);
  assert.equal(formatSmartValue('plain text'), 'plain text');
});

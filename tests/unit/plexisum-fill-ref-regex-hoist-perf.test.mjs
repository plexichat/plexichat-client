// Scalar regression for the PlexiSum fill-series reference regex hoist.
// buildFillSeries() -> shiftFormulaReferences() -> formulaReferences() used to
// rebuild a /g cell-reference scanner (plus two identifier-guard regexes) for
// every filled row. They are now one lazily built, bounded bundle whose getter
// resets lastIndex. Build counts, identity, flags, lastIndex and pure fill
// outputs only -- no DOM, no deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  buildFillSeries,
  getFormulaRefRegexes,
  clearFormulaRefRegexes,
  formulaRefRegexStats,
} = await import('../../src/js/suite/apps/plexisum/workspace/helpers.js');

test('one reference-regex bundle is built across many fill rows', () => {
  clearFormulaRefRegexes();
  assert.equal(formulaRefRegexStats.builds, 0, 'regex bundle starts unbuilt');

  const first = getFormulaRefRegexes();
  assert.equal(formulaRefRegexStats.builds, 1, 'first access builds the bundle once');
  assert.equal(first.refs.global, true, 'shared scanner is global');
  assert.equal(first.refs.lastIndex, 0);

  for (let i = 0; i < 500; i += 1) {
    const filled = buildFillSeries(['=A1+B$2+$C3'], 40, { direction: 'down' });
    assert.equal(filled.length, 40);
  }
  assert.equal(formulaRefRegexStats.builds, 1,
    '20000 filled rows must not rebuild the /g scanner');
  assert.equal(Object.is(getFormulaRefRegexes(), first), true,
    'the exact same regex bundle is reused');
  assert.equal(first.refs.lastIndex, 0, 'no exec state leaks across fills');
});

test('hoisted scanner keeps fill semantics and resets a dirty lastIndex', () => {
  clearFormulaRefRegexes();
  assert.deepEqual(buildFillSeries(['=A1+1'], 3, { direction: 'down' }), [
    '=A2+1', '=A3+1', '=A4+1',
  ]);
  assert.deepEqual(buildFillSeries(['=B2+C$3+$D4'], 2, { direction: 'down' }), [
    '=B3+C$3+$D5', '=B4+C$3+$D6',
  ]);
  // LOG10 is a function name, not a cell reference; it must stay untouched.
  assert.deepEqual(buildFillSeries(['=LOG10(A1)+A2'], 2, { direction: 'down' }), [
    '=LOG10(A2)+A3', '=LOG10(A3)+A4',
  ]);

  const re = getFormulaRefRegexes().refs;
  assert.ok(re.exec('A1 B2'), 'shared scanner still matches a reference');
  assert.notEqual(re.lastIndex, 0, 'direct exec advances lastIndex');
  assert.deepEqual(buildFillSeries(['=A1+1'], 2, { direction: 'down' }), [
    '=A2+1', '=A3+1',
  ], 'a dirty lastIndex must not change fill output');
  assert.equal(re.lastIndex, 0, 'the getter reset the scanner before the fill');
  assert.equal(formulaRefRegexStats.builds, 1);

  clearFormulaRefRegexes();
  assert.equal(formulaRefRegexStats.builds, 0);
});

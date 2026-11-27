// Scalar regression for the PlexiSum formula-error cause-regex hoist.
// findCauseRefs() used to compile a fresh /g scanner for each error-cell
// explanation (up to four per call). The scanners are now one lazily built,
// bounded bundle whose uses reset lastIndex. Build counts, identity, flags,
// lastIndex and pure cause outputs only -- no DOM, no deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  findCauseRefs,
  getCauseRefRegexes,
  clearCauseRefRegexes,
  causeRefRegexStats,
} = await import('../../src/js/suite/apps/plexisum/formula-engine/error-explain.js');

test('one cause-regex bundle is built across many error explanations', () => {
  clearCauseRefRegexes();
  assert.equal(causeRefRegexStats.builds, 0, 'regex bundle starts unbuilt');

  const first = getCauseRefRegexes();
  assert.equal(causeRefRegexStats.builds, 1, 'first access builds the bundle once');
  for (const scanner of Object.values(first)) {
    assert.equal(scanner.global, true, 'every shared scanner is global');
    assert.equal(scanner.lastIndex, 0);
  }

  const cases = [
    ['#REF!', '=SUM(A1:C3)+D5#REF!'],
    ['#DIV/0!', '=A1/$B$2'],
    ['#DIV/0!', '=A1/0'],
    ['#VALUE!', '=A1+B1'],
    ['#N/A', '=A1+B1'],
  ];
  for (let i = 0; i < 400; i += 1) {
    for (const [code, formula] of cases) findCauseRefs(formula, code);
  }
  assert.equal(causeRefRegexStats.builds, 1,
    '2000 explanations must not rebuild the /g scanners');
  assert.equal(Object.is(getCauseRefRegexes(), first), true,
    'the exact same regex bundle is reused');
  for (const scanner of Object.values(first)) {
    assert.equal(scanner.lastIndex, 0, 'no exec state leaks across explanations');
  }
});

test('hoisted scanners keep findCauseRefs semantics and reset dirty lastIndex', () => {
  clearCauseRefRegexes();
  assert.deepEqual(findCauseRefs('=SUM(A1:C3)+D5#REF!', '#REF!').map((r) => r.ref), ['D5']);
  assert.deepEqual(findCauseRefs('=A1/$B$2', '#DIV/0!').map((r) => [r.ref, r.row, r.column]),
    [['$B$2', 1, 1]]);
  assert.deepEqual(findCauseRefs('=A1/0', '#DIV/0!').map((r) => r.ref), ['0']);

  const cells = new Map([
    ['0:0', { value: 10, value_type: 'number' }],
    ['0:1', { value: 'abc', value_type: 'text' }],
  ]);
  const valueRefs = findCauseRefs('=A1+B1', '#VALUE!', { getCell: (r, c) => cells.get(`${r}:${c}`) });
  assert.deepEqual(valueRefs.map((r) => r.ref), ['B1']);
  assert.deepEqual(findCauseRefs('=A1+B1', '#N/A').map((r) => r.ref), ['A1', 'B1']);

  // A dirty global lastIndex on a shared scanner must not corrupt a later call.
  const shared = getCauseRefRegexes();
  shared.divisor.lastIndex = 3;
  assert.deepEqual(findCauseRefs('=A1/$B$2', '#DIV/0!').map((r) => r.ref), ['$B$2']);
  assert.equal(shared.divisor.lastIndex, 0);
  shared.cellRef.lastIndex = 5;
  assert.deepEqual(findCauseRefs('=A1+B1', '#N/A').map((r) => r.ref), ['A1', 'B1']);
  assert.equal(shared.cellRef.lastIndex, 0);
});

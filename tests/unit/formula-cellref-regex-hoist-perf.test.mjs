// Scalar regression for the parseCellRef() regex hoist (PlexiSum formula
// engine). parseCellRef runs once per CELL_REF node, twice per range endpoint,
// and once per ref in the persistent-fingerprint walk; a regex literal there
// compiled a brand-new RegExp on every call. It is now one lazily built,
// flag-less (stateless) RegExp shared across calls. Pure/cache assertions only
// -- no DOM, no deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseCellRef,
    clearCellRefRegex,
    cellRefRegexStats,
    getCellRefRegex,
} from '../../src/js/suite/apps/plexisum/formula-engine/parser.js';

test('cell-ref regex is built once across many parseCellRef calls', () => {
    clearCellRefRegex();
    assert.equal(cellRefRegexStats.builds, 0, 'regex starts unbuilt after reset');

    const first = getCellRefRegex();
    assert.equal(cellRefRegexStats.builds, 1, 'first access builds the regex once');
    assert.equal(first.global, false, 'shared regex is stateless (no /g)');

    for (let i = 0; i < 2000; i += 1) {
        parseCellRef(`A${(i % 100) + 1}`);
    }
    assert.equal(cellRefRegexStats.builds, 1,
        '2000 cell-ref parses must not rebuild the regex');
    assert.equal(Object.is(getCellRefRegex(), first), true,
        'the exact same RegExp object is reused');
});

test('hoisted regex keeps parseCellRef semantics identical', () => {
    clearCellRefRegex();
    assert.deepEqual(parseCellRef('A1'), { sheet: null, row: 0, col: 0 });
    assert.deepEqual(parseCellRef('$B$2'), { sheet: null, row: 1, col: 1 });
    assert.deepEqual(parseCellRef('Sheet1!C3'), { sheet: 'Sheet1', row: 2, col: 2 });
    assert.deepEqual(parseCellRef("'Sheet 1'!D4"), { sheet: 'Sheet 1', row: 3, col: 3 });
    assert.deepEqual(parseCellRef('AA10'), { sheet: null, row: 9, col: 26 });
    assert.equal(cellRefRegexStats.builds, 1,
        'a mixed batch of refs still builds only one regex');
});

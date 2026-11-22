/**
 * Regression tests: named-range resolution must be bounded. A workbook loaded
 * from a file is untrusted input; a cyclic named-range alias chain previously
 * recursed without limit in parseCellRef() and overflowed the stack.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseCellRef } from '../../src/js/suite/apps/plexisum/formula-engine/parser.js';
import { evaluateFormula } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

test('two-name named-range cycle is rejected instead of recursing forever', () => {
    assert.throws(
        () => parseCellRef('A', { A: 'B', B: 'A' }),
        /Circular named range reference: A/,
    );
});

test('self-referential named range is rejected', () => {
    assert.throws(
        () => parseCellRef('LOOP', { LOOP: 'LOOP' }),
        /Circular named range reference: LOOP/,
    );
});

test('longer alias cycle is rejected at the repeated name', () => {
    assert.throws(
        () => parseCellRef('A', { A: 'B', B: 'C', C: 'A' }),
        /Circular named range reference: A/,
    );
});

test('valid named-range chains still resolve', () => {
    assert.deepEqual(parseCellRef('A', { A: 'B', B: 'A1' }), { sheet: null, row: 0, col: 0 });
    assert.deepEqual(parseCellRef('B', { A: 'B', B: 'A1' }), { sheet: null, row: 0, col: 0 });
});

test('prototype names are not treated as user-defined ranges', () => {
    // `in` used to see Object.prototype members; own-property checks do not.
    assert.throws(() => parseCellRef('toString', {}), /Invalid cell reference/);
    assert.throws(() => parseCellRef('constructor', {}), /Invalid cell reference/);
});

test('evaluating a formula with a cyclic named range returns an error, not a stack overflow', () => {
    const result = evaluateFormula('A', () => null, { A: 'B', B: 'A' });
    assert.equal(typeof result, 'string');
    assert.match(result, /^#(REF|VALUE|NAME)\??!?$/);
});

/**
 * The functions this engine owns and the server engine deliberately leaves.
 *
 * The server engine implements a subset of this one; its README divergence
 * table records the families that live only here -- the dynamic-array family,
 * the LINEST machinery, the volatile trio, the introspective forms and the
 * array-plumbing wrappers -- as `#NAME?` on the server and implemented here.
 * The server repository pins its half of that row
 * (``test_sum_cross_engine.py``); this pins ours, so a function dropped from
 * the registry fails here rather than surfacing as `#NAME?` on a sheet.
 *
 * The other half of the same table row is OFFSET's and INDEX's multi-cell
 * forms: the server returns a flat list where this engine returns a row-major
 * matrix, so the shape is pinned here as well.
 *
 * Run with: node --test tests/unit/formula-client-only.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

// A1:B4 as a four-row, two-column block: A = 1..4 down the rows, B = 10..40.
function fixture() {
    const cells = new Map();
    const put = (row, col, value) => cells.set(`${row}:${col}`, {
        value, formula: null, value_type: 'number',
    });
    [1, 2, 3, 4].forEach((value, index) => put(index, 0, value));
    [10, 20, 30, 40].forEach((value, index) => put(index, 1, value));
    return (sheet, row, col) => cells.get(`${row}:${col}`) ?? null;
}

// One call per function the server engine answers #NAME? for. A call that
// reports a different error still proves the name is registered here; the
// concrete shapes are pinned in the test below.
const SERVER_ABSENT_CALLS = [
    'SORT(A1:B4)',
    'FILTER(A1:A4,B1:B4>15)',
    'HSTACK(A1:A2,B1:B2)',
    'VSTACK(A1:B1,A1:B1)',
    'TAKE(A1:B4,2)',
    'DROP(A1:B4,1)',
    'WRAPROWS(A1:A4,2)',
    'WRAPCOLS(A1:A4,2)',
    'TOROW(A1:B2)',
    'TOCOL(A1:B2)',
    'CHOOSEROWS(A1:B4,1)',
    'CHOOSECOLS(A1:B4,1)',
    'EXPAND(A1:A2,2,3)',
    'SEQUENCE(2,2)',
    'UNIQUE(A1:A4)',
    'LINEST(A1:A4,B1:B4)',
    'LOGEST(A1:A4,B1:B4)',
    'TREND(A1:A4,B1:B4)',
    'GROWTH(A1:A4,B1:B4)',
    'RAND()',
    'RANDBETWEEN(1,10)',
    'RANDARRAY(2,2)',
    'ISREF(A1)',
    'ISFORMULA(A1)',
    'SHEET()',
    'SHEETS()',
    'INFO("numfile")',
    'ISOMITTED(A1)',
    'LAMBDA(1)',
    'LET(1,2)',
    'ARRAYFORMULA(A1:B2)',
    'ANDARRAY(TRUE,TRUE)',
    'ORARRAY(TRUE,FALSE)',
];

test('the functions the server engine leaves are implemented here', () => {
    const engine = createFormulaEngine();
    const resolve = fixture();
    for (const call of SERVER_ABSENT_CALLS) {
        const result = engine.evaluate(call, resolve);
        assert.notEqual(
            result,
            '#NAME?',
            `${call} answered #NAME?: the server engine owns that name, this one does not`,
        );
    }
});

test('OFFSET and INDEX return a row-major matrix', () => {
    const engine = createFormulaEngine();
    const resolve = fixture();
    // A multi-cell result is a row-major matrix, and a single row or column of
    // it is still wrapped, so a whole-column slice is a column matrix.
    assert.deepEqual(engine.evaluate('OFFSET(A1,0,0,2,2)', resolve), [[1, 10], [2, 20]]);
    assert.deepEqual(engine.evaluate('OFFSET(A1,1,1,2,1)', resolve), [[20], [30]]);
    assert.deepEqual(
        engine.evaluate('INDEX(A1:B4,0,2)', resolve),
        [[10], [20], [30], [40]],
    );
    assert.deepEqual(
        engine.evaluate('INDEX(A1:B4,0,0)', resolve),
        [[1, 10], [2, 20], [3, 30], [4, 40]],
    );
    // A single cell is a scalar, not a one-by-one matrix.
    assert.equal(engine.evaluate('INDEX(A1:B4,2,1)', resolve), 2);
});

/**
 * Unit tests for the PlexiSum client-side formula engine.
 *
 * Run with: node --test tests/unit/
 *
 * The formula engine is a pure ESM module with no DOM dependencies, so it
 * can be exercised directly under Node's built-in test runner.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    createFormulaEngine,
    evaluateFormula,
    getFormulaCounts,
    getAllFormulaNames,
} from '../../src/js/suite/apps/plexisum/formula-engine/index.js';
import { tokenize } from '../../src/js/suite/apps/plexisum/formula-engine/tokenizer.js';
import { parseFormula } from '../../src/js/suite/apps/plexisum/formula-engine/parser.js';
import { CellChangeTracker, IncrementalRecalcEngine, computeCellDiff } from '../../src/js/suite/apps/plexisum/diff-engine.js';
import { detectContentType, formatSmartValue, autoFitColumn, estimateCellWidth } from '../../src/js/suite/apps/plexisum/dynamic-format.js';
import { ClientFormulaRuntime, extractRefs } from '../../src/js/suite/apps/plexisum/client-formulas.js';
import { createColumnStore } from '../../src/js/suite/apps/plexisum/formula-engine/column-store.js';

// ── helpers ───────────────────────────────────────────────────────────────

function makeCells(entries) {
    const map = new Map();
    for (const [key, cell] of Object.entries(entries)) {
        map.set(key, {
            value_type: 'number',
            value: null,
            formula: null,
            ...cell,
        });
    }
    return map;
}

function resolverFrom(map) {
    return (sheet, row, col) => {
        const cell = map.get(`${row}:${col}`);
        if (!cell) return null;
        return { value: cell.value, formula: cell.formula, value_type: cell.value_type };
    };
}

function expectNumber(actual, expected, tolerance = 1e-9) {
    assert.equal(typeof actual, 'number', `expected number, got ${JSON.stringify(actual)}`);
    assert.ok(
        Math.abs(actual - expected) < tolerance,
        `expected ${expected}, got ${actual}`,
    );
}

// ── tokenizer ─────────────────────────────────────────────────────────────

test('tokenizer handles function names containing digits', () => {
    const tokens = tokenize('BIN2DEC(1010)');
    assert.equal(tokens[0].type, 'function');
    assert.equal(tokens[0].value, 'BIN2DEC');
});

test('tokenizer keeps range references as single tokens', () => {
    const tokens = tokenize('SUM(A1:B10)');
    assert.equal(tokens[2].type, 'range_ref');
    assert.equal(tokens[2].value, 'A1:B10');
});

test('tokenizer keeps sheet-qualified cell refs', () => {
    const tokens = tokenize("'Sheet 1'!A1");
    assert.equal(tokens[0].type, 'cell_ref');
    const unquoted = tokenize('Sheet1!A1');
    assert.equal(unquoted[0].type, 'cell_ref');
    assert.equal(unquoted[0].value, 'Sheet1!A1');
});

test('tokenizer distinguishes boolean constants', () => {
    const tokens = tokenize('IF(TRUE, 1, 2)');
    // tokens: [function IF, lparen, boolean TRUE, comma, ...]
    assert.equal(tokens[2].type, 'boolean');
    assert.equal(tokens[2].value, true);
    const bare = tokenize('TRUE');
    assert.equal(bare[0].type, 'boolean');
    assert.equal(bare[0].value, true);
});

test('tokenizer handles SUMX2MY2-style names', () => {
    const tokens = tokenize('SUMX2MY2(A1:B2)');
    assert.equal(tokens[0].type, 'function');
    assert.equal(tokens[0].value, 'SUMX2MY2');
});

// ── parser ────────────────────────────────────────────────────────────────

test('parser builds nested binary op tree with precedence', () => {
    const ast = parseFormula('1 + 2 * 3');
    assert.equal(ast.type, 'binary_op');
    assert.equal(ast.value, '+');
    assert.equal(ast.children[1].value, '*');
});

test('parser handles function calls with ranges', () => {
    const ast = parseFormula('SUM(A1:B2)');
    assert.equal(ast.type, 'function_call');
    assert.equal(ast.value, 'SUM');
    assert.equal(ast.children[0].type, 'range_ref');
});

// ── arithmetic + operators ────────────────────────────────────────────────

test('arithmetic basics', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=1+2', r), 3);
    expectNumber(engine.evaluate('=2*3+4', r), 10);
    expectNumber(engine.evaluate('=2^10', r), 1024);
    expectNumber(engine.evaluate('=10/4', r), 2.5);
    expectNumber(engine.evaluate('=7%', r), 0.07);
    expectNumber(engine.evaluate('=-(3+4)', r), -7);
});

test('unary signs nest and unary plus is the identity', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Repeated signs nest as unary operators, as in Excel: `--1` is `-(-1)`.
    // They used to be read as a binary operator with no left operand, which
    // surfaced as #VALUE!.
    expectNumber(engine.evaluate('=--1', r), 1);
    expectNumber(engine.evaluate('=+-1', r), -1);
    expectNumber(engine.evaluate('=-+1', r), -1);
    expectNumber(engine.evaluate('=---1', r), -1);
    expectNumber(engine.evaluate('=-+-+1', r), 1);
    // Unary minus coerces to a number; unary plus leaves its operand alone, so
    // Excel's `+"2"` stays the text `"2"` and `+TRUE` stays TRUE.
    assert.equal(engine.evaluate('=+"2"', r), '2');
    assert.equal(engine.evaluate('=+"2abc"', r), '2abc');
    assert.equal(engine.evaluate('=+TRUE', r), true);
    expectNumber(engine.evaluate('=-"2"', r), -2);
    expectNumber(engine.evaluate('=-TRUE', r), -1);
});

test('division by zero returns #DIV/0!', () => {
    const engine = createFormulaEngine();
    assert.equal(engine.evaluate('=1/0', () => null), '#DIV/0!');
});

test('string concatenation with &', () => {
    const engine = createFormulaEngine();
    assert.equal(engine.evaluate('="a"&"b"&1', () => null), 'ab1');
});

test('comparison operators', () => {
    const engine = createFormulaEngine();
    assert.equal(engine.evaluate('=1<2', () => null), true);
    assert.equal(engine.evaluate('=3>=3', () => null), true);
    assert.equal(engine.evaluate('="a"="a"', () => null), true);
});

// ── logical ───────────────────────────────────────────────────────────────

test('IF / AND / OR / NOT / IFERROR / IFNA', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=IF(1>2, "yes", "no")', r), 'no');
    assert.equal(engine.evaluate('=AND(TRUE, 1=1)', r), true);
    assert.equal(engine.evaluate('=OR(FALSE, FALSE)', r), false);
    assert.equal(engine.evaluate('=NOT(FALSE)', r), true);
    assert.equal(engine.evaluate('=IFERROR(1/0, "oops")', r), 'oops');
    assert.equal(engine.evaluate('=IFNA(NA(), "missing")', r), 'missing');
    // AND/OR need at least one argument. The zero-argument guard sat below the
    // lazy branch and so never ran: AND() answered TRUE and OR() FALSE where
    // Excel (and the server engine) say #VALUE!.
    assert.equal(engine.evaluate('=AND()', r), '#VALUE!');
    assert.equal(engine.evaluate('=OR()', r), '#VALUE!');
    // Excel's third argument is optional: a false test yields FALSE.
    assert.equal(engine.evaluate('=IF(1,2)', r), 2);
    assert.equal(engine.evaluate('=IF(0,2)', r), false);
    assert.equal(engine.evaluate('=IF(TRUE,1)', r), 1);
    assert.equal(engine.evaluate('=IF(FALSE,1)', r), false);
    expectNumber(engine.evaluate('=IF(1,2)+2', r), 4);
    assert.equal(engine.evaluate('=IF(1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=IF(1,2,3,4)', r), '#VALUE!');
    // AND/OR do not short-circuit: every argument is evaluated, so an error
    // anywhere propagates even when an earlier argument already decides the
    // result, and the first error in argument order wins. Stopping at the
    // deciding argument answered FALSE for AND(FALSE, 1/0) while the server
    // engine propagated the error.
    assert.equal(engine.evaluate('=AND(FALSE, 1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=OR(TRUE, 1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=AND(FALSE, NA())', r), '#N/A');
    assert.equal(engine.evaluate('=OR(TRUE, NA())', r), '#N/A');
    assert.equal(engine.evaluate('=AND(NA(), 1/0)', r), '#N/A');
    assert.equal(engine.evaluate('=OR(1/0, NA())', r), '#DIV/0!');
});

test('an omitted argument is a blank value', () => {
    // An empty slot between commas is Excel's "missing" operand, which reads
    // exactly like a blank cell. The leading and middle forms used to be a
    // parse error and only a trailing comma was tolerated (silently dropped),
    // so the two engines disagreed about `SUM(1,)`.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({}));
    expectNumber(engine.evaluate('=SUM(1,)', r), 1);
    expectNumber(engine.evaluate('=SUM(,1)', r), 1);
    expectNumber(engine.evaluate('=SUM(1,,2)', r), 3);
    expectNumber(engine.evaluate('=SUM(,)', r), 0);
    // A blank num_chars is 0, not the argument's default.
    assert.equal(engine.evaluate('=LEFT("abc",)', r), '');
    expectNumber(engine.evaluate('=ROUND(1.5,)', r), 2);
    assert.equal(engine.evaluate('=IF(FALSE,1,)', r), null);
    assert.equal(engine.evaluate('=CONCATENATE("a",)', r), 'a');
    assert.equal(engine.evaluate('=AND(TRUE,)', r), false);
    expectNumber(engine.evaluate('=MAX(,5)', r), 5);
});

test('SINH / COSH report #NUM! instead of a non-finite value', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({}));
    expectNumber(engine.evaluate('=SINH(1)', r), 1.1752011936438014, 1e-12);
    expectNumber(engine.evaluate('=COSH(1)', r), 1.5430806348152437, 1e-12);
    expectNumber(engine.evaluate('=TANH(1)', r), 0.7615941559557649, 1e-12);
    // Past ~710 the double overflows. Infinity is not a spreadsheet value --
    // toNumber() refuses it on the way in -- so Excel's #NUM! is the answer.
    assert.equal(engine.evaluate('=SINH(1000)', r), '#NUM!');
    assert.equal(engine.evaluate('=COSH(1000)', r), '#NUM!');
});

// ── aggregate over ranges ─────────────────────────────────────────────────

test('SUM / AVERAGE / COUNT over a cell range', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '0:1': { value_type: 'number', value: 20 },
        '1:0': { value_type: 'number', value: 30 },
        '1:1': { value_type: 'text', value: 'hi' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=SUM(A1:B2)', r), 60);
    expectNumber(engine.evaluate('=AVERAGE(A1:B2)', r), 20);
    expectNumber(engine.evaluate('=COUNT(A1:B2)', r), 3);
    expectNumber(engine.evaluate('=COUNTA(A1:B2)', r), 4);
    expectNumber(engine.evaluate('=MIN(A1:B2)', r), 10);
    expectNumber(engine.evaluate('=MAX(A1:B2)', r), 30);
});

test('aggregates follow Excel when an operand is an error', () => {
    // SUM/AVERAGE/MIN/MAX/PRODUCT propagate the error, while COUNT ignores it
    // (it counts numbers only) and COUNTA counts it (it is not empty).
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=SUM(1, 1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=AVERAGE(1, 1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=MIN(1, 1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=MAX(1, 1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=PRODUCT(1, 1/0)', r), '#DIV/0!');
    expectNumber(engine.evaluate('=COUNT(1, 1/0)', r), 1);
    expectNumber(engine.evaluate('=COUNTA(1, 1/0)', r), 2);

    // An error cell inside a referenced range behaves the same way.
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 4 },
        '1:0': { value_type: 'formula', formula: '1/0' },
    });
    const rr = resolverFrom(cells);
    assert.equal(engine.evaluate('=SUM(A1:A2)', rr), '#DIV/0!');
    expectNumber(engine.evaluate('=COUNT(A1:A2)', rr), 1);
    expectNumber(engine.evaluate('=COUNTA(A1:A2)', rr), 2);
});

test('conditional aggregates SUMIF / COUNTIF / AVERAGEIF', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 5 },
        '0:1': { value_type: 'number', value: 10 },
        '1:0': { value_type: 'number', value: 15 },
        '1:1': { value_type: 'number', value: 20 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=SUMIF(A1:B2, ">10")', r), 35);
    expectNumber(engine.evaluate('=COUNTIF(A1:B2, ">10")', r), 2);
    expectNumber(engine.evaluate('=AVERAGEIF(A1:B2, ">10")', r), 17.5);
});

// ── lookup ────────────────────────────────────────────────────────────────

test('VLOOKUP finds values in the first column', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'text', value: 'two' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    assert.equal(engine.evaluate('=VLOOKUP(2, A1:B2, 2, FALSE)', r), 'two');
    // A text key compares against a numeric one the way `=` does, so "2" finds
    // the row keyed by 2; a lookup value that does not read as a number is a
    // miss (#N/A), not the #VALUE! the coercion used to raise.
    assert.equal(engine.evaluate('=VLOOKUP("2", A1:B2, 2, FALSE)', r), 'two');
    assert.equal(engine.evaluate('=VLOOKUP("x", A1:B2, 2)', r), '#N/A');
});

test('XLOOKUP finds exact matches', () => {
    const cells = makeCells({
        '0:0': { value_type: 'text', value: 'a' },
        '0:1': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'text', value: 'b' },
        '1:1': { value_type: 'number', value: 2 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=XLOOKUP("b", A1:A2, B1:B2)', r), 2);
});

test('MATCH and LOOKUP search the first column of a block', () => {
    // A block reaches MATCH as a row-major matrix. Flattening the whole
    // rectangle let a value in column B match at a position that is not a row
    // at all: with A1="one" and B1=10, MATCH(10, A1:B2, 0) answered 2 - the
    // row *below* the cell that holds it.
    const cells = makeCells({
        '0:0': { value_type: 'text', value: 'one' },
        '0:1': { value_type: 'number', value: 10 },
        '1:0': { value_type: 'text', value: 'two' },
        '1:1': { value_type: 'number', value: 20 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=MATCH("one", A1:B2, 0)', r), 1);
    expectNumber(engine.evaluate('=MATCH("two", A1:B2, 0)', r), 2);
    assert.equal(engine.evaluate('=MATCH(10, A1:B2, 0)', r), '#N/A');
    assert.equal(engine.evaluate('=MATCH(20, A1:B2, 0)', r), '#N/A');
});

test('MATCH ranks types instead of coercing every entry with toNumber', () => {
    const cells = makeCells({
        '0:0': { value_type: 'text', value: 'aaa' },
        '1:0': { value_type: 'text', value: 'bbb' },
        '2:0': { value_type: 'text', value: 'ccc' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    // Sorted ascending, so the answer is the last entry <= the lookup value.
    // toNumber threw #VALUE! on "aaa" and the old scan swallowed that into
    // the length of the vector: every one of these answered 3.
    expectNumber(engine.evaluate('=MATCH("aaa", A1:A3)', r), 1);
    expectNumber(engine.evaluate('=MATCH("bbb", A1:A3)', r), 2);
    expectNumber(engine.evaluate('=MATCH("ccc", A1:A3)', r), 3);
    expectNumber(engine.evaluate('=MATCH("zzz", A1:A3)', r), 3);
    // match_type -1 walks a descending vector, so ascending data misses it.
    assert.equal(engine.evaluate('=MATCH("ccc", A1:A3, -1)', r), '#N/A');
});

test('LOOKUP answers #N/A when nothing is <= the lookup value', () => {
    const cells = makeCells({
        '0:0': { value_type: 'text', value: 'aaa' },
        '1:0': { value_type: 'text', value: 'bbb' },
        '2:0': { value_type: 'text', value: 'ccc' },
        '0:1': { value_type: 'number', value: 10 },
        '1:1': { value_type: 'number', value: 20 },
        '2:1': { value_type: 'number', value: 30 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    // LOOKUP assumes an ascending vector and takes the last entry <= the
    // lookup value. The old scan coerced with toNumber, which threw #VALUE!
    // on every entry of a text vector and reported no match at all.
    assert.equal(engine.evaluate('=LOOKUP("bbb", A1:A3)', r), 'bbb');
    assert.equal(engine.evaluate('=LOOKUP("bb", A1:A3)', r), 'aaa');
    assert.equal(engine.evaluate('=LOOKUP("zzz", A1:A3)', r), 'ccc');
    expectNumber(engine.evaluate('=LOOKUP("bbb", A1:A3, B1:B3)', r), 20);
    // The last entry <= the lookup value, so 25 lands on 20 and 9 finds
    // nothing at all.
    expectNumber(engine.evaluate('=LOOKUP(25, B1:B3)', r), 20);
    assert.equal(engine.evaluate('=LOOKUP(9, B1:B3)', r), '#N/A');
    // The match position indexes the result vector, not the lookup vector.
    assert.equal(engine.evaluate('=LOOKUP(20, B1:B3, A1:A3)', r), 'bbb');
    // Nothing in B is <= 0, so there is no match. This used to fall through
    // to the last result entry and answer 30.
    assert.equal(engine.evaluate('=LOOKUP(0, B1:B3)', r), '#N/A');
});

test('INDEX truncates its offsets and treats 0 as the whole column or row', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'number', value: 10 },
        '0:2': { value_type: 'number', value: 100 },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'number', value: 20 },
        '1:2': { value_type: 'number', value: 200 },
        '2:0': { value_type: 'number', value: 3 },
        '2:1': { value_type: 'number', value: 30 },
        '2:2': { value_type: 'number', value: 300 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=INDEX(A1:C3, 2, 3)', r), 200);
    // Excel truncates a fractional offset, so 2.7 is column 2. The offset
    // used to index straight into the array, which answered #REF! because
    // 2.7 was compared against the block's width.
    expectNumber(engine.evaluate('=INDEX(A1:C3, 1.9, 2.7)', r), 10);
    // 0 selects every row / every column of the block, so the whole second
    // column comes back as a block that SUM can add up. Both engines used to
    // answer an error here (#VALUE! in this one, #REF! in the server).
    assert.deepEqual(engine.evaluate('=INDEX(A1:C3, 0, 2)', r), [[10], [20], [30]]);
    assert.deepEqual(engine.evaluate('=INDEX(A1:C3, 2, 0)', r), [2, 20, 200]);
    expectNumber(engine.evaluate('=SUM(INDEX(A1:C3, 0, 2))', r), 60);
    expectNumber(engine.evaluate('=SUM(INDEX(A1:C3, 2, 0))', r), 222);
    // A negative offset is #VALUE!, one past the block is #REF!.
    assert.equal(engine.evaluate('=INDEX(A1:C3, -1, 1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=INDEX(A1:C3, 4, 1)', r), '#REF!');
    assert.equal(engine.evaluate('=INDEX(A1:C3, 1, 4)', r), '#REF!');
    // A single cell is a 1x1 block, and an error offset still propagates.
    expectNumber(engine.evaluate('=INDEX(B1, 1)', r), 10);
    assert.equal(engine.evaluate('=INDEX(A1:C3, 1/0, 1)', r), '#DIV/0!');
});

test('a bare range is a matrix and a matrix in a scalar slot is #VALUE!', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:1': { value: 10 },
        '1:0': { value: 2 }, '1:1': { value: 20 },
        '2:0': { value: 3 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    // A bare range reads as the row-major matrix, as the server engine does.
    assert.deepEqual(e.evaluate('=A1:B2', r), [[1, 10], [2, 20]]);
    // A whole column keeps its orientation; a whole row stays a flat vector.
    assert.deepEqual(e.evaluate('=INDEX(A1:B2, 0, 2)', r), [[10], [20]]);
    assert.deepEqual(e.evaluate('=INDEX(A1:B2, 1, 0)', r), [1, 10]);
    // A nested call answering a matrix follows the pooled scalarize rule in a
    // value slot, while an array-valued lookup array still searches each cell.
    assert.equal(e.evaluate('=NUMBERVALUE(A1:A3)', r), '#VALUE!');
    assert.equal(e.evaluate('=IF(1, OFFSET(A1, 0, 0, 3, 1))', r), '#VALUE!');
    expectNumber(e.evaluate('=MATCH(3, OFFSET(A1, 0, 0, 3, 1), 0)', r), 3);
});

test('ROUND family rounds halves away from zero and respects sign', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Excel breaks ties away from zero; Math.round breaks them toward
    // +Infinity, so negatives used to come out a step late.
    expectNumber(engine.evaluate('=ROUND(2.5, 0)', r), 3);
    expectNumber(engine.evaluate('=ROUND(-2.5, 0)', r), -3);
    expectNumber(engine.evaluate('=ROUND(-2.25, 1)', r), -2.3);
    // Binary-float noise must not tip a true half the wrong way.
    expectNumber(engine.evaluate('=ROUND(2.675, 2)', r), 2.68);
    // ROUNDUP moves away from zero and ROUNDDOWN toward it, for either sign.
    expectNumber(engine.evaluate('=ROUNDUP(-2.1, 0)', r), -3);
    expectNumber(engine.evaluate('=ROUNDUP(2.1, 0)', r), 3);
    expectNumber(engine.evaluate('=ROUNDDOWN(-2.5, 0)', r), -2);
    expectNumber(engine.evaluate('=ROUNDDOWN(2.5, 0)', r), 2);
    // The digit count is truncated and capped so a huge exponent cannot
    // overflow the power-of-ten factor into NaN.
    expectNumber(engine.evaluate('=ROUND(1.2345, 1.9)', r), 1.2);
    expectNumber(engine.evaluate('=ROUND(1, 99999999999)', r), 1);
});

test('CEILING and FLOOR follow Excel sign rules', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Signs matching: the magnitude rounds away from zero.
    expectNumber(engine.evaluate('=CEILING(2.5, 1)', r), 3);
    expectNumber(engine.evaluate('=CEILING(-2.5, -2)', r), -4);
    expectNumber(engine.evaluate('=FLOOR(3.7, 2)', r), 2);
    expectNumber(engine.evaluate('=FLOOR(-2.5, -2)', r), -2);
    // A negative number with a positive significance mirrors the direction:
    // CEILING moves toward zero, FLOOR away from it.
    expectNumber(engine.evaluate('=CEILING(-1.5, 1)', r), -1);
    expectNumber(engine.evaluate('=FLOOR(-2.5, 1)', r), -3);
    // A positive number with a negative significance is #NUM!.
    assert.equal(engine.evaluate('=CEILING(3.1, -3)', r), '#NUM!');
    assert.equal(engine.evaluate('=FLOOR(2.5, -2)', r), '#NUM!');
    // The final multiply is snapped to spreadsheet precision instead of
    // leaking binary noise.
    expectNumber(engine.evaluate('=FLOOR(1.58, 0.1)', r), 1.5);
    expectNumber(engine.evaluate('=CEILING(8.26, 0.05)', r), 8.3);
});

test('MOD and POWER match Excel on signs and non-finite results', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Excel's MOD is n - d*INT(n/d), so the result carries the divisor's sign.
    expectNumber(engine.evaluate('=MOD(-7, 2)', r), 1);
    expectNumber(engine.evaluate('=MOD(7, -2)', r), -1);
    expectNumber(engine.evaluate('=MOD(-2.5, 2)', r), 1.5);
    // A negative base with a fractional exponent, and any overflow, are #NUM!.
    // Math.pow answered NaN/Infinity and the raw value leaked into the cell.
    assert.equal(engine.evaluate('=POWER(-7, 0.5)', r), '#NUM!');
    assert.equal(engine.evaluate('=(-8)^0.5', r), '#NUM!');
    assert.equal(engine.evaluate('=1e300^2', r), '#NUM!');
    // Zero to a negative power is 1 / 0**n, i.e. #DIV/0!.
    assert.equal(engine.evaluate('=POWER(0, -3)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=0^-1', r), '#DIV/0!');
    // The ordinary cases are untouched.
    expectNumber(engine.evaluate('=0^0', r), 1);
    expectNumber(engine.evaluate('=(-8)^3', r), -512);
    expectNumber(engine.evaluate('=9^0.5', r), 3);
    // Excel's ^ is left-associative: 2^3^2 is (2^3)^2, not 2^(3^2).
    expectNumber(engine.evaluate('=2^3^2', r), 64);
    expectNumber(engine.evaluate('=2^(3^2)', r), 512);
    expectNumber(engine.evaluate('=2^-1^2', r), 0.25);
});

// ── text ──────────────────────────────────────────────────────────────────

test('text functions', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=UPPER("hello")', r), 'HELLO');
    assert.equal(engine.evaluate('=LOWER("HELLO")', r), 'hello');
    assert.equal(engine.evaluate('=LEN("hello")', r), 5);
    assert.equal(engine.evaluate('=LEFT("hello", 2)', r), 'he');
    assert.equal(engine.evaluate('=RIGHT("hello", 2)', r), 'lo');
    assert.equal(engine.evaluate('=MID("hello", 2, 3)', r), 'ell');
    // Excel truncates fractional start_num/num_chars before slicing, as the
    // server engine's int() does. Slicing with the raw floats truncated each
    // bound separately, so MID("hello", 1.9, 1.9) sliced (0, 2) for "he"
    // instead of MID("hello", 1, 1) = "h".
    assert.equal(engine.evaluate('=MID("hello", 1.9, 1.9)', r), 'h');
    assert.equal(engine.evaluate('=MID("hello", 2.5, 1.5)', r), 'e');
    assert.equal(engine.evaluate('=MID("abcdef", 2.9, 2.9)', r), 'bc');
    // Zero characters yields the empty string; RIGHT gets its own branch
    // because slice(-0) would otherwise return the whole string.
    assert.equal(engine.evaluate('=LEFT("hello", 0)', r), '');
    assert.equal(engine.evaluate('=RIGHT("hello", 0)', r), '');
    // A negative character count is #VALUE!, as in Excel.
    assert.equal(engine.evaluate('=LEFT("hello", -1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=RIGHT("hello", -1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=MID("hello", 2, -1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=REPLACE("hello", 2, 3, "XY")', r), 'hXYo');
    // REPLACE follows the same rule: a negative num_chars is #VALUE!. The
    // old slice bound duplicated the untouched prefix instead, so
    // REPLACE("hello", 2, -1, "X") answered "hXhello".
    assert.equal(engine.evaluate('=REPLACE("hello", 2, -1, "X")', r), '#VALUE!');
    assert.equal(engine.evaluate('=REPLACE("hello", 2, -0.5, "X")', r), '#VALUE!');
    assert.equal(engine.evaluate('=TRIM("  hi  ")', r), 'hi');
    // Excel collapses internal runs of spaces, not just the ends.
    assert.equal(engine.evaluate('=TRIM("  a    b  ")', r), 'a b');
    assert.equal(engine.evaluate('=CONCAT("a", "b", "c")', r), 'abc');
    assert.equal(engine.evaluate('=REPT("ab", 3)', r), 'ababab');
    // Text counts UTF-16 code units, as in Excel: an emoji is two units, so
    // positions can land inside a surrogate pair and keep the surviving
    // half, FIND answers unit positions, and CODE reports the first unit.
    expectNumber(engine.evaluate('=LEN("😀")', r), 2);
    expectNumber(engine.evaluate('=LEN("😀😃")', r), 4);
    assert.equal(engine.evaluate('=LEFT("😀😃😄", 1)', r), '\uD83D');
    assert.equal(engine.evaluate('=RIGHT("😀😃😄", 1)', r), '\uDE04');
    assert.equal(engine.evaluate('=MID("😀😃😄", 2, 1)', r), '\uDE00');
    expectNumber(engine.evaluate('=FIND("😃", "😀😃😄")', r), 3);
    expectNumber(engine.evaluate('=FIND("😄", "😀😃😄", 2)', r), 5);
    expectNumber(engine.evaluate('=CODE("😀")', r), 55357);
    // A FIND/SEARCH start past the end of the text is #VALUE! even for an
    // empty search string: indexOf clamps an out-of-range start, which used
    // to answer length + 1 here while the server engine said #VALUE!.
    assert.equal(engine.evaluate('=FIND("", "abc", 5)', r), '#VALUE!');
    assert.equal(engine.evaluate('=SEARCH("", "abc", 5)', r), '#VALUE!');
    // REPT is bounded at 32,767 UTF-16 units on both engines, so a single
    // formula cannot materialise a multi-gigabyte string on a read path. The
    // cap used to exist only on the server, so a huge repeat answered
    // #VALUE! there and a giant string here.
    assert.equal(engine.evaluate('=REPT("x", 32768)', r), '#VALUE!');
    assert.equal(engine.evaluate('=REPT("😀", 16384)', r), '#VALUE!');
    assert.equal(engine.evaluate('=REPT("x", 32767)', r).length, 32767);
});

test('GCD and LCM follow Excel argument rules', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=GCD(12, 18)', r), 6);
    expectNumber(engine.evaluate('=LCM(4, 6)', r), 12);
    // A non-integer argument is truncated toward zero, not divided into.
    // The Euclidean loop used to answer 1.5 for GCD(1.5, 3).
    expectNumber(engine.evaluate('=GCD(1.5, 3)', r), 1);
    expectNumber(engine.evaluate('=LCM(2.9, 3)', r), 6);
    // A negative argument is #NUM! rather than a divisor of its absolute
    // value (GCD(-4, 6) used to answer 2), and so is one past 2^53.
    assert.equal(engine.evaluate('=GCD(-4, 6)', r), '#NUM!');
    assert.equal(engine.evaluate('=LCM(-4, 6)', r), '#NUM!');
    assert.equal(engine.evaluate('=GCD(2^54, 3)', r), '#NUM!');
    assert.equal(engine.evaluate('=GCD("x", 3)', r), '#VALUE!');
    // Arguments are read left to right, the way the server engine's
    // per-argument loop does: an earlier argument's #NUM! is answered before
    // a later argument is even read. Mapping every argument first gave the
    // later #VALUE! precedence (GCD(-1, "x") answered #VALUE!).
    assert.equal(engine.evaluate('=GCD(-1, "x")', r), '#NUM!');
    assert.equal(engine.evaluate('=LCM(-1, "x")', r), '#NUM!');
    assert.equal(engine.evaluate('=GCD("x", -1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=LCM("x", -1)', r), '#VALUE!');
    // Zero is allowed: it makes the least common multiple zero.
    expectNumber(engine.evaluate('=LCM(0, 5)', r), 0);
    expectNumber(engine.evaluate('=GCD(0, 5)', r), 5);
    // A range contributes each of its cells.
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 12 },
        '1:0': { value_type: 'number', value: 18 },
    });
    expectNumber(engine.evaluate('=GCD(A1:A2)', resolverFrom(cells)), 6);
});

test('CONCAT joins a range cell by cell', () => {
    // A range argument reaches the function as a row-major matrix, and joining
    // that with Array#toString put a comma between every cell: CONCAT(A1:A3)
    // answered "1,2,3" where Excel concatenates the cells into "123".
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'text', value: 'a' },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'text', value: 'b' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    assert.equal(engine.evaluate('=CONCAT(A1:A2)', r), '12');
    assert.equal(engine.evaluate('=CONCATENATE(A1:A2)', r), '12');
    // A 2-D block walks row-major, the same order SUM sees.
    assert.equal(engine.evaluate('=CONCAT(A1:B2)', r), '1a2b');
    // A blank cell contributes nothing, and text arguments still concatenate
    // around the flattened range.
    assert.equal(engine.evaluate('=CONCAT(A1:A3)', r), '12');
    assert.equal(engine.evaluate('=CONCAT(A1:A2, "!", B1)', r), '12!a');
});

test('VALUE and NUMBERVALUE parse a whole numeric string', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // parseFloat() used to stop at the first unreadable character, so a
    // thousands separator truncated the number and trailing garbage was
    // silently accepted instead of yielding #VALUE!.
    expectNumber(engine.evaluate('=VALUE("1,234.5")', r), 1234.5);
    assert.equal(engine.evaluate('=VALUE("1.5abc")', r), '#VALUE!');
    assert.equal(engine.evaluate('=VALUE("")', r), '#VALUE!');
    // Excel also reads a leading currency symbol, a trailing percent sign and
    // a parenthesised negative.
    expectNumber(engine.evaluate('=VALUE("$1,000")', r), 1000);
    expectNumber(engine.evaluate('=VALUE("12%")', r), 0.12);
    expectNumber(engine.evaluate('=VALUE("(100)")', r), -100);
    // NUMBERVALUE keeps its locale separators but is just as strict.
    expectNumber(engine.evaluate('=NUMBERVALUE("2.500,27", ",", ".")', r), 2500.27);
    expectNumber(engine.evaluate('=NUMBERVALUE("3.5%")', r), 0.035);
    assert.equal(engine.evaluate('=NUMBERVALUE("1.5abc")', r), '#VALUE!');
});

test('PROPER capitalises each word and lower-cases the rest', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Excel starts a new word after any non-letter, so every run of letters is
    // capitalised at the front and lowered behind it.
    assert.equal(engine.evaluate('=PROPER("hello wORLD")', r), 'Hello World');
    assert.equal(engine.evaluate(`=PROPER("o'neil")`, r), "O'Neil");
    assert.equal(engine.evaluate('=PROPER("2-cent")', r), '2-Cent');
});

test('PRODUCT and SUMPRODUCT ignore non-numeric cells', () => {
    const engine = createFormulaEngine();
    const cells = makeCells({
        '0:0': { value: 1 },
        '1:0': { value: 2 },
        '2:0': { value: 3 },
        '0:1': { value: 4 },
        '1:1': { value: 'x', value_type: 'text' },
        '2:1': { value: 5.5 },
    });
    const r = resolverFrom(cells);
    // Excel skips text in a range instead of failing the whole formula, the
    // way SUM/MIN/MAX already did.
    expectNumber(engine.evaluate('=PRODUCT(A1:B3)', r), 1 * 2 * 3 * 4 * 5.5);
    // ...and SUMPRODUCT counts a text entry as zero.
    expectNumber(engine.evaluate('=SUMPRODUCT(A1:A3, B1:B3)', r), 1 * 4 + 2 * 0 + 3 * 5.5);
});

test('SUMPRODUCT reads text and logicals the way Excel does', () => {
    const engine = createFormulaEngine();
    const cells = makeCells({
        '0:0': { value_type: 'text', value: '2abc' },
        '1:0': { value_type: 'text', value: '5' },
        '2:0': { value_type: 'boolean', value: true },
        '0:1': { value: 3 },
        '1:1': { value: 4 },
        '2:1': { value: 5 },
    });
    const r = resolverFrom(cells);
    // A text entry counts only when the whole string reads as a number:
    // parseFloat("2abc") is 2, which Excel refuses, so it contributes zero.
    // A logical entry is 1/0.
    expectNumber(engine.evaluate('=SUMPRODUCT(A1:A3)', r), 6);
    expectNumber(engine.evaluate('=SUMPRODUCT(A1:A3, B1:B3)', r), 0 * 3 + 5 * 4 + 1 * 5);
});

test('SUBSTITUTE replaces a specific instance', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=SUBSTITUTE("hello world", "l", "L", 2)', r), 'helLo world');
    assert.equal(engine.evaluate('=SUBSTITUTE("aaa", "a", "b", 2)', r), 'aba');
    assert.equal(engine.evaluate('=SUBSTITUTE("hello world", "l", "L")', r), 'heLLo worLd');
    // Excel truncates a fractional instance_num, as the server engine's int()
    // does. Without the truncation the loop never matched the fractional
    // instance and fell through to the replace-all branch, so 1.5 replaced
    // every occurrence ("bbbb") instead of only the first ("baaa").
    assert.equal(engine.evaluate('=SUBSTITUTE("aaaa", "a", "b", 1.5)', r), 'baaa');
    assert.equal(engine.evaluate('=SUBSTITUTE("aaaa", "a", "b", 2.5)', r), 'abaa');
    assert.equal(engine.evaluate('=SUBSTITUTE("hello world", "l", "L", 1.9)', r), 'heLlo world');
    // A value that truncates below one occurrence is #VALUE!, not a
    // replace-all.
    assert.equal(engine.evaluate('=SUBSTITUTE("aaaa", "a", "b", 0.5)', r), '#VALUE!');
    assert.equal(engine.evaluate('=SUBSTITUTE("aaaa", "a", "b", -0.5)', r), '#VALUE!');
});

test('TEXT renders an Excel serial date in the requested year format', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // DATE(2024,1,15) = serial 45306. Adding the Unix-epoch offset instead of
    // subtracting it pushed the rendered year out to 2164.
    assert.equal(engine.evaluate('=TEXT(DATE(2024, 1, 15), "yyyy-mm-dd")', r), '2024-01-15');
    assert.equal(engine.evaluate('=TEXT(45291, "yyyy")', r), '2023-12-31');
});

test('FIND is case-sensitive, SEARCH is not', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // FIND("L") against lowercase "hello" fails (case-sensitive), while
    // SEARCH("L") finds it (case-insensitive). Both return the 1-based index.
    assert.equal(engine.evaluate('=FIND("l", "hello", 1)', r), 3);
    assert.equal(engine.evaluate('=FIND("L", "hello", 1)', r), '#VALUE!');
    expectNumber(engine.evaluate('=SEARCH("L", "hello", 1)', r), 3);
    assert.equal(engine.evaluate('=FIND("x", "hello")', r), '#VALUE!');
});

test('FIND and SEARCH truncate a fractional start_num', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Excel truncates start_num toward zero, so a fractional start does not
    // fall past the end of the text: FIND("","",1.5) searches from 1 and
    // answers 1, where the raw fraction leaked into the past-the-end check.
    expectNumber(engine.evaluate('=FIND("", "", 1.5)', r), 1);
    expectNumber(engine.evaluate('=SEARCH("", "", 1.5)', r), 1);
    expectNumber(engine.evaluate('=FIND("b", "abc", 2.5)', r), 2);
    // A start that truncates below 1 is still #VALUE!.
    assert.equal(engine.evaluate('=FIND("b", "abc", 0.5)', r), '#VALUE!');
    assert.equal(engine.evaluate('=FIND("b", "abc", -0.5)', r), '#VALUE!');
});

test('ISBLANK is true only for a genuinely empty cell', () => {
    const engine = createFormulaEngine();
    const cells = makeCells({
        '0:0': { value_type: 'text', value: '', formula: null },
        '0:1': { value_type: 'text', value: 'x', formula: null },
    });
    const r = resolverFrom(cells);
    // A cell holding the empty string contains text, so it is not blank.
    assert.equal(engine.evaluate('=ISBLANK(A1)', r), false);
    assert.equal(engine.evaluate('=ISBLANK("")', r), false);
    assert.equal(engine.evaluate('=ISBLANK(B1)', r), false);
    // An untouched cell really is blank.
    assert.equal(engine.evaluate('=ISBLANK(A9)', r), true);
});

// ── date ──────────────────────────────────────────────────────────────────

test('date functions', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=DATE(2024, 1, 15)', r), 45306);
    expectNumber(engine.evaluate('=YEAR(45306)', r), 2024);
    expectNumber(engine.evaluate('=MONTH(45306)', r), 1);
    expectNumber(engine.evaluate('=DAY(45306)', r), 15);
    expectNumber(engine.evaluate('=DAYS(45306, 45300)', r), 6);
});

test('NOW keeps the time of day', () => {
    // NOW() was serialized with the whole-day helper, so it returned exactly
    // TODAY() and HOUR/MINUTE/SECOND of NOW() were always zero.
    const engine = createFormulaEngine();
    const r = () => null;
    const now = engine.evaluate('=NOW()', r);
    const today = engine.evaluate('=TODAY()', r);
    assert.equal(today, Math.floor(today));
    assert.ok(now >= today && now < today + 1, 'NOW() is TODAY() plus the elapsed day');
    assert.ok(now - today > 0, 'NOW() carries a fractional time of day');

    // That fraction is the host wall clock, up to the latency of a couple of
    // evaluations.
    const base = new Date();
    const baseSerial = (base.getTime() - new Date(1899, 11, 30).getTime()) / 86400000;
    assert.ok(Math.abs(now - baseSerial) < 2 / 1440);
    expectNumber(engine.evaluate('=HOUR(NOW())', r), base.getHours());
});

test('NOW and TODAY take no arguments', () => {
    // A stray argument used to be ignored, so NOW(1) answered the clock;
    // Excel rejects the call and the server engine answers #VALUE!.
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=NOW(1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=TODAY(1)', r), '#VALUE!');
    assert.equal(engine.evaluate('=TODAY("x")', r), '#VALUE!');
});

test('TIME folds into a single day', () => {
    // The components were summed without wrapping, so TIME(27, 0, 0) claimed
    // 1.125 days instead of 03:00 (0.125), and negative components produced a
    // nonsense serial instead of Excel's #NUM!.
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=TIME(0, 0, 0)', r), 0);
    expectNumber(engine.evaluate('=TIME(24, 0, 0)', r), 0);
    // 27:00 is 03:00 the next day, and the clock accessors agree.
    expectNumber(engine.evaluate('=TIME(27, 0, 0)', r), 0.125);
    expectNumber(engine.evaluate('=HOUR(TIME(27, 0, 0))', r), 3);
    // Minutes and seconds roll into the hour the same way.
    expectNumber(engine.evaluate('=MINUTE(TIME(0, 90, 0))', r), 30);
    expectNumber(engine.evaluate('=TIME(12, 30, 0)', r), 12.5 / 24);
    expectNumber(engine.evaluate('=HOUR(TIME(23, 59, 59))', r), 23);

    // A component outside Excel's 0..32767 window is #NUM!.
    assert.equal(engine.evaluate('=TIME(-1, 0, 0)', r), '#NUM!');
    assert.equal(engine.evaluate('=TIME(0, -1, 0)', r), '#NUM!');
    assert.equal(engine.evaluate('=TIME(0, 0, -1)', r), '#NUM!');
    assert.equal(engine.evaluate('=TIME(32768, 0, 0)', r), '#NUM!');
});

test('WEEKNUM honors its return_type', () => {
    // The return type was accepted and then ignored, so every call behaved
    // like ISO-8601 type 21. Excel's default (type 1) numbers from the week
    // containing January 1 with Sunday as the first day, so Sunday Jan 7 2024
    // opens week 2 where ISO-8601 still says week 1.
    const engine = createFormulaEngine();
    const r = () => null;
    // Jan 1 2024 is a Monday, so the week containing it runs Sun Dec 31 to Sat Jan 6.
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 1))', r), 1);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 7))', r), 2);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 7), 1)', r), 2);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 8), 1)', r), 2);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 17))', r), 3);
    // A Sunday-start year can run to week 53.
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2023, 12, 31), 1)', r), 53);

    // Type 2 (and its synonym 11) starts the week on Monday, which puts Sunday
    // Jan 7 back into week 1; type 12 starts on Tuesday.
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 7), 2)', r), 1);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 7), 11)', r), 1);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 7), 12)', r), 2);

    // Type 21 is ISO-8601: week 1 holds the year's first Thursday.
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 7), 21)', r), 1);
    expectNumber(engine.evaluate('=WEEKNUM(DATE(2024, 1, 15), 21)', r), 3);

    // An unrecognized return type is #NUM!, as in Excel.
    assert.equal(engine.evaluate('=WEEKNUM(DATE(2024, 1, 15), 4)', r), '#NUM!');
});

test('NETWORKDAYS and WORKDAY honor the holidays argument', () => {
    // Both functions document an optional `holidays` argument. Neither used
    // it, so a formula supplying holidays got a plausible-looking count that
    // silently ignored them.
    const engine = createFormulaEngine();
    // DATE(2024,1,15) = serial 45306 (a Monday), so:
    //   Jan 1 = 45292, Jan 6 = 45297 (Sat), Jan 7 = 45298 (Sun).
    const r = () => null;

    // Jan 1-7 2024 contains five weekdays (Mon-Fri).
    expectNumber(engine.evaluate('=NETWORKDAYS(DATE(2024, 1, 1), DATE(2024, 1, 7))', r), 5);
    // A single-value holiday (Wed Jan 3) drops one weekday.
    expectNumber(
        engine.evaluate('=NETWORKDAYS(DATE(2024, 1, 1), DATE(2024, 1, 7), DATE(2024, 1, 3))', r),
        4,
    );
    // A holiday that lands on a weekend is already excluded, so it must not
    // subtract twice (Sat Jan 6).
    expectNumber(
        engine.evaluate('=NETWORKDAYS(DATE(2024, 1, 1), DATE(2024, 1, 7), DATE(2024, 1, 6))', r),
        5,
    );

    // Holidays supplied as a range: A1:C2 is a rectangle containing one
    // holiday plus a blank and a text label, neither of which may poison the
    // result.
    const cells = makeCells({
        '0:0': { value: 45294 },              // A1 = Wed Jan 3
        '0:1': { value: null },               // B1 blank
        '0:2': { value: 'note', value_type: 'text' }, // C1 label
    });
    const rangeResolver = resolverFrom(cells);
    expectNumber(
        engine.evaluate('=NETWORKDAYS(DATE(2024, 1, 1), DATE(2024, 1, 7), A1:C1)', rangeResolver),
        4,
    );

    // WORKDAY: Jan 15 (Mon) + 1 workday = Jan 16; Jan 19 (Fri) + 1 = Mon Jan 22.
    expectNumber(engine.evaluate('=WORKDAY(DATE(2024, 1, 15), 1)', r), 45307);
    expectNumber(engine.evaluate('=WORKDAY(DATE(2024, 1, 19), 1)', r), 45313);
    // Holidays push the result past the holiday.
    expectNumber(engine.evaluate('=WORKDAY(DATE(2024, 1, 15), 1, DATE(2024, 1, 16))', r), 45308);
    // Negative days walk backwards instead of returning the start date.
    expectNumber(engine.evaluate('=WORKDAY(DATE(2024, 1, 15), -1)', r), 45303);
    // Zero days is the start date itself.
    expectNumber(engine.evaluate('=WORKDAY(DATE(2024, 1, 15), 0)', r), 45306);
});

test('WEEKDAY honors every Excel return type', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // Jan 15 2024 is a Monday, Jan 16 a Tuesday, Jan 21 a Sunday.
    // Types 1 and 17 are Sunday-first, 11 Monday-first, 12 Tuesday-first.
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 11)', r), 1);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 21), 11)', r), 7);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 12)', r), 7);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 16), 12)', r), 1);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 13)', r), 6);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 16)', r), 3);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 17)', r), 2);
    // Type 3 is the odd one out: 0..6 numbered from Monday.
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 3)', r), 0);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 21), 3)', r), 6);
    // Anything outside Excel's documented set is #NUM!, not a raw 0..6 day.
    assert.equal(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 0)', r), '#NUM!');
    assert.equal(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 99)', r), '#NUM!');
});

test('date arithmetic helpers', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 2)', r), 1);
    // Return type 1 (the default) is Sunday-first: Jan 15 2024 is a Monday,
    // so it is 2; Sunday is 1 and Saturday is 7.
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15), 1)', r), 2);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 21), 1)', r), 1);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 20), 1)', r), 7);
    expectNumber(engine.evaluate('=WEEKDAY(DATE(2024, 1, 15))', r), 2);
    // End of February 2024: 2024 is a leap year, so the last day is the 29th.
    // DATE(2024,1,15) is serial 45306; Jan 31 = 45322; Feb 29 = 45351.
    expectNumber(engine.evaluate('=EOMONTH(DATE(2024, 1, 15), 1)', r), 45351);
    // Jan 15 + 3 months = Apr 15, 2024 = serial 45397.
    expectNumber(engine.evaluate('=EDATE(DATE(2024, 1, 15), 3)', r), 45397);
    // Negative months walk backwards: Jan 15 - 1 month = Dec 15, 2023 (45275),
    // and the month-end for Dec 2023 is the 31st (45291). EDATE/EOMONTH used
    // to overshoot by a year because JS % keeps the sign of the dividend.
    expectNumber(engine.evaluate('=EDATE(DATE(2024, 1, 15), -1)', r), 45275);
    expectNumber(engine.evaluate('=EOMONTH(DATE(2024, 1, 15), -1)', r), 45291);
    expectNumber(engine.evaluate('=EDATE(DATE(2024, 1, 15), -13)', r), 44910);
    expectNumber(engine.evaluate('=EOMONTH(DATE(2024, 1, 15), -13)', r), 44926);
});

// ── financial ─────────────────────────────────────────────────────────────

test('financial functions', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=PMT(0.01, 12, 1000)', r), -88.8487886783417);
    expectNumber(engine.evaluate('=FV(0.05, 10, -100)', r), 1257.789253554884);
    expectNumber(engine.evaluate('=NPV(0.1, 100, 100, 100)', r), 248.68519909842223);
    expectNumber(engine.evaluate('=SLN(10000, 1000, 5)', r), 1800);
});

test('DB rejects a zero cost', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // A zero cost leaves ``salvage / cost`` undefined, so Excel answers #NUM!.
    // Without the guard a period below 1 skipped the loop and returned 0,
    // where the server engine returns #NUM!.
    assert.equal(engine.evaluate('=DB(0, 0, 1, 0)', r), '#NUM!');
    assert.equal(engine.evaluate('=DB(0, 100, 5, 1)', r), '#NUM!');
    // A zero *period* with a real cost is a plain zero, not an error.
    expectNumber(engine.evaluate('=DB(1000, 100, 5, 0)', r), 0);
});

test('financial, distribution and combinatorics ranges and domains', () => {
    const engine = createFormulaEngine();
    const cells = makeCells({
        '0:6': { value_type: 'number', value: -1000 },
        '1:6': { value_type: 'number', value: 200 },
        '2:6': { value_type: 'number', value: 300 },
        '3:6': { value_type: 'number', value: 400 },
        '4:6': { value_type: 'number', value: 500 },
        '5:6': { value_type: 'number', value: 600 },
    });
    const r = resolverFrom(cells);
    // A range argument is a series: NPV reads its numbers instead of refusing
    // the whole argument, and IRR/MIRR/XNPV read the same block.
    expectNumber(engine.evaluate('=NPV(0.1, G1:G6)', r), 403.94318908578333);
    expectNumber(engine.evaluate('=IRR(G1:G6)', r), 0.23291940737673406);
    expectNumber(engine.evaluate('=MIRR(G1:G6, 0.1, 0.12)', r), 0.19115353719309525);
    // A distribution, and its inverse round-tripping through the CDF.
    expectNumber(engine.evaluate('=NORMDIST(42, 40, 1.5, TRUE)', r), 0.9087887152305422);
    expectNumber(engine.evaluate('=GAMMADIST(10, 9, 2, TRUE)', r), 0.06809363472182793);
    // Excel reports #NUM! for a domain outside the distribution, and when the
    // number of successes exceeds the trials (it used to answer 0).
    assert.equal(engine.evaluate('=GAMMALN(0)', r), '#NUM!');
    assert.equal(engine.evaluate('=BINOMDIST(11, 10, 0.5, FALSE)', r), '#NUM!');
    // An overflowing factorial or multinomial is #NUM!, not Infinity: the
    // result used to leak out of the engine as a number that is not one.
    assert.equal(engine.evaluate('=FACT(171)', r), '#NUM!');
    assert.equal(engine.evaluate('=MULTINOMIAL(170, 1)', r), '#NUM!');
    assert.equal(engine.evaluate('=PMT(-2, 1.5, 1000)', r), '#NUM!');
});

// ── statistical ───────────────────────────────────────────────────────────

test('statistical functions', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=MEDIAN(3, 1, 2)', r), 2);
    expectNumber(engine.evaluate('=AVERAGEA(1, 2, 3)', r), 2);
    // The A variants count a text entry as part of the set (as zero) rather
    // than skipping it, and read it whole: "2abc" is zero, not 2.
    expectNumber(engine.evaluate('=AVERAGEA("2abc", 3)', r), 1.5);
    expectNumber(engine.evaluate('=MAXA(1, "2abc", 2)', r), 2);
    expectNumber(engine.evaluate('=MINA(1, "2abc", 2)', r), 0);
    expectNumber(engine.evaluate('=STDEV(2, 4, 6)', r), 2);
    expectNumber(engine.evaluate('=VAR(2, 4, 6)', r), 4);
    expectNumber(engine.evaluate('=GEOMEAN(2, 8)', r), 4);
    expectNumber(engine.evaluate('=COMBIN(5, 2)', r), 10);
    expectNumber(engine.evaluate('=FACT(5)', r), 120);
});

test('LARGE / SMALL work over cell ranges', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 3 },
        '0:1': { value_type: 'number', value: 1 },
        '0:2': { value_type: 'number', value: 2 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=LARGE(A1:C1, 2)', r), 2);
    expectNumber(engine.evaluate('=SMALL(A1:C1, 2)', r), 2);
});

test('LARGE / SMALL quickselect matches full-sort order statistics', () => {
    // Deterministic pseudo-random-ish input (seeded LCG) so the median-of-three
    // quickselect is exercised against every possible k, including duplicates
    // and the extremes.
    const n = 4096;
    const cells = new Map();
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 1000;
    const values = [];
    for (let i = 0; i < n; i++) {
        const v = next();
        values.push(v);
        cells.set(`${i}:0`, { value_type: 'number', value: v });
    }
    const sorted = [...values].sort((a, b) => a - b);
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    for (let k = 1; k <= n; k += 97) {
        expectNumber(engine.evaluate(`=LARGE(A1:A${n}, ${k})`, r), sorted[n - k]);
        expectNumber(engine.evaluate(`=SMALL(A1:A${n}, ${k})`, r), sorted[k - 1]);
    }
    // Extremes
    expectNumber(engine.evaluate(`=LARGE(A1:A${n}, 1)`, r), sorted[n - 1]);
    expectNumber(engine.evaluate(`=LARGE(A1:A${n}, ${n})`, r), sorted[0]);
    expectNumber(engine.evaluate(`=SMALL(A1:A${n}, 1)`, r), sorted[0]);
    expectNumber(engine.evaluate(`=SMALL(A1:A${n}, ${n})`, r), sorted[n - 1]);
    // Out-of-range k -> #NUM
    assert.equal(engine.evaluate(`=LARGE(A1:A${n}, 0)`, r), '#NUM!');
    assert.equal(engine.evaluate(`=LARGE(A1:A${n}, ${n + 1})`, r), '#NUM!');
    assert.equal(engine.evaluate('=LARGE(A1:A2, 3)', r), '#NUM!');
});

test('PERCENTILE / QUARTILE quickselect matches sort-based interpolation', () => {
    const n = 2048;
    const cells = new Map();
    let seed = 987654321;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 10000;
    const values = [];
    for (let i = 0; i < n; i++) {
        const v = next();
        values.push(v);
        cells.set(`${i}:0`, { value_type: 'number', value: v });
    }
    const sorted = [...values].sort((a, b) => a - b);
    const reference = (p) => {
        const rank = p * (n - 1);
        const lo = Math.floor(rank);
        const hi = Math.ceil(rank);
        if (lo === hi) return sorted[lo];
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
    };
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    for (const p of [0, 0.001, 0.01, 0.25, 0.333, 0.5, 0.75, 0.9, 0.99, 1]) {
        expectNumber(engine.evaluate(`=PERCENTILE(A1:A${n}, ${p})`, r), reference(p));
    }
    // QUARTILE q/4 must agree with PERCENTILE at the same points.
    for (const q of [0, 1, 2, 3, 4]) {
        const p = q / 4;
        expectNumber(engine.evaluate(`=QUARTILE(A1:A${n}, ${q})`, r), reference(p));
    }
    // Single element: every percentile is that element.
    const one = makeCells({ '0:0': { value_type: 'number', value: 42 } });
    const r1 = resolverFrom(one);
    expectNumber(engine.evaluate('=PERCENTILE(A1, 0.5)', r1), 42);
    // Out-of-range p and bad q -> #NUM
    assert.equal(engine.evaluate(`=PERCENTILE(A1:A${n}, -0.1)`, r), '#NUM!');
    assert.equal(engine.evaluate(`=PERCENTILE(A1:A${n}, 1.5)`, r), '#NUM!');
    assert.equal(engine.evaluate(`=QUARTILE(A1:A${n}, 5)`, r), '#NUM!');
    // Empty range -> #NUM
    const empty = makeCells({});
    const re = resolverFrom(empty);
    assert.equal(engine.evaluate('=PERCENTILE(A1:A10, 0.5)', re), '#NUM!');
    assert.equal(engine.evaluate('=LARGE(A1:A10, 1)', re), '#NUM!');
    assert.equal(engine.evaluate('=MEDIAN(A1:A10)', re), '#NUM!');
});

test('MEDIAN quickselect matches sort-based reference for odd and even n', () => {
    // MEDIAN must agree with the full-sort result on both odd and even
    // lengths (even n does two selections and averages them), including
    // duplicates from the seeded LCG.
    const n = 4096;
    const cells = new Map();
    let seed = 424242;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 1000;
    const values = [];
    for (let i = 0; i < n; i++) {
        const v = next();
        values.push(v);
        cells.set(`${i}:0`, { value_type: 'number', value: v });
    }
    const reference = (slice) => {
        const sorted = [...slice].sort((a, b) => a - b);
        const mid = sorted.length >> 1;
        if (sorted.length % 2 === 1) return sorted[mid];
        return (sorted[mid - 1] + sorted[mid]) / 2;
    };
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    for (const len of [1, 2, 3, 7, 100, 101, 999, 1000, 2047, 2048, n]) {
        expectNumber(engine.evaluate(`=MEDIAN(A1:A${len})`, r), reference(values.slice(0, len)), 1e-9);
    }
    // Duplicates: [7, 7, 2, 2] -> median 4.5; [7, 7] -> 7. A FRESH engine is
    // used here because the engine caches by formula string, and
    // `=MEDIAN(A1:A2)` was already evaluated against the big map above.
    const engine2 = createFormulaEngine();
    const dup = makeCells({
        '0:0': { value_type: 'number', value: 7 },
        '0:1': { value_type: 'number', value: 7 },
        '0:2': { value_type: 'number', value: 2 },
        '1:0': { value_type: 'number', value: 2 },
    });
    const rd = resolverFrom(dup);
    expectNumber(engine2.evaluate('=MEDIAN(A1:C2)', rd), 4.5);
    expectNumber(engine2.evaluate('=MEDIAN(A1:B1)', rd), 7);
    expectNumber(engine2.evaluate('=MEDIAN(A1:A2)', rd), 4.5);
    // Text and blanks are ignored (Excel semantics, same as LARGE).
    const mixed = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '0:1': { value_type: 'text', value: 'hello' },
        '1:0': { value_type: 'number', value: 20 },
        '1:1': { value_type: 'number', value: null },
    });
    const rm = resolverFrom(mixed);
    expectNumber(engine2.evaluate('=MEDIAN(A1:B2)', rm), 15);
});

test('RANK matches sort-based competition ranking in both orders', () => {
    const n = 4096;
    const cells = new Map();
    let seed = 777;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 1000;
    const values = [];
    for (let i = 0; i < n; i++) {
        const v = next();
        values.push(v);
        cells.set(`${i}:0`, { value_type: 'number', value: v });
    }
    const desc = [...values].sort((a, b) => b - a);
    const asc = [...values].sort((a, b) => a - b);
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    for (const t of [values[0], values[123], values[2048], 500, 999]) {
        if (!desc.includes(t)) continue;
        // Default order ranks the largest value 1; order=1 ranks the smallest 1.
        expectNumber(engine.evaluate(`=RANK(${t}, A1:A${n})`, r), desc.indexOf(t) + 1);
        expectNumber(engine.evaluate(`=RANK(${t}, A1:A${n}, 1)`, r), asc.indexOf(t) + 1);
    }
    // Missing targets -> #N/A
    assert.equal(engine.evaluate(`=RANK(1000000, A1:A${n})`, r), '#N/A');
    assert.equal(engine.evaluate(`=RANK(-1, A1:A${n})`, r), '#N/A');
    // Ties share the top rank of their set: [7,7,2,2] -> 7 ranks 1, 2 ranks 3.
    const dup = makeCells({
        '0:0': { value_type: 'number', value: 7 },
        '0:1': { value_type: 'number', value: 7 },
        '0:2': { value_type: 'number', value: 2 },
        '1:0': { value_type: 'number', value: 2 },
    });
    const rd = resolverFrom(dup);
    const e2 = createFormulaEngine();
    expectNumber(e2.evaluate('=RANK(7, A1:C2)', rd), 1);
    expectNumber(e2.evaluate('=RANK(2, A1:C2)', rd), 3);
    expectNumber(e2.evaluate('=RANK(2, A1:C2, 1)', rd), 1);
});

test('PERCENTRANK matches sort-based reference and handles bounds', () => {
    const n = 4096;
    const cells = new Map();
    let seed = 31337;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 1000;
    const values = [];
    for (let i = 0; i < n; i++) {
        const v = next();
        values.push(v);
        cells.set(`${i}:0`, { value_type: 'number', value: v });
    }
    const sorted = [...values].sort((a, b) => a - b);
    const reference = (x) => {
        let less = 0, equal = 0;
        for (const v of sorted) {
            if (v < x) less++;
            else if (v === x) equal++;
        }
        return (less + 0.5 * equal) / sorted.length;
    };
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    const rounded = (x) => Math.round(reference(x) * 1000) / 1000;
    const lo = sorted[0], hi = sorted[sorted.length - 1];
    for (const x of [values[0], values[500], values[4000], 42, 999, lo, hi]) {
        if (x < lo || x > hi) continue;
        expectNumber(engine.evaluate(`=PERCENTRANK(A1:A${n}, ${x})`, r), rounded(x), 1e-12);
    }
    // Out of range -> #N/A; empty range -> #NUM
    assert.equal(engine.evaluate(`=PERCENTRANK(A1:A${n}, 1000000)`, r), '#N/A');
    const empty = makeCells({});
    const re = resolverFrom(empty);
    assert.equal(engine.evaluate('=PERCENTRANK(A1:A10, 5)', re), '#NUM!');
    // Small deterministic set: (less + 0.5*equal) / n with default 3-digit rounding.
    const small = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '0:1': { value_type: 'number', value: 20 },
        '0:2': { value_type: 'number', value: 20 },
        '0:3': { value_type: 'number', value: 30 },
    });
    const rs = resolverFrom(small);
    const es = createFormulaEngine();
    expectNumber(es.evaluate('=PERCENTRANK(A1:D1, 20)', rs), 0.5); // (1 + 0.5*2) / 4
    expectNumber(es.evaluate('=PERCENTRANK(A1:D1, 10)', rs), 0.125); // (0 + 0.5) / 4
    expectNumber(es.evaluate('=PERCENTRANK(A1:D1, 30)', rs), 0.875); // (3 + 0.5) / 4
});

test('RANK / PERCENTRANK stream ranges containing formula cells', () => {
    // Formula cells inside the range evaluate through the deferred range
    // reader; text is ignored. Numeric set is [10, 20, 30].
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '1:0': { value_type: 'formula', formula: 'A1*2', value: null },
        '2:0': { value_type: 'number', value: 30 },
        '3:0': { value_type: 'text', value: 'nope' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=RANK(20, A1:A4)', r), 2);
    expectNumber(engine.evaluate('=RANK(30, A1:A4)', r), 1);
    expectNumber(engine.evaluate('=RANK(10, A1:A4, 1)', r), 1);
    expectNumber(engine.evaluate('=PERCENTRANK(A1:A4, 20)', r), 0.5); // (1 + 0.5) / 3
    assert.equal(engine.evaluate('=RANK(99, A1:A4)', r), '#N/A');
});

test('quickselect survives already-sorted and reverse-sorted input', () => {
    // Median-of-three pivoting must handle monotonic arrays (the classic
    // worst case for naive quickselect) without degenerating or losing data.
    const n = 4096;
    const build = (vals) => {
        const cells = new Map();
        for (let i = 0; i < n; i++) {
            cells.set(`${i}:0`, { value_type: 'number', value: vals[i] });
        }
        return cells;
    };
    const asc = Array.from({ length: n }, (_, i) => i + 1);
    const desc = [...asc].reverse();
    const engine = createFormulaEngine();
    for (const vals of [asc, desc]) {
        const r = resolverFrom(build(vals));
        for (let k = 1; k <= n; k += 137) {
            expectNumber(engine.evaluate(`=LARGE(A1:A${n}, ${k})`, r), n - k + 1, 1e-12);
            expectNumber(engine.evaluate(`=SMALL(A1:A${n}, ${k})`, r), k, 1e-12);
        }
        expectNumber(engine.evaluate(`=PERCENTILE(A1:A${n}, 0.5)`, r), (n + 1) / 2, 1e-12);
        // MEDIAN on monotonic input is the midpoint (even n -> 2048.5).
        expectNumber(engine.evaluate(`=MEDIAN(A1:A${n})`, r), (n + 1) / 2, 1e-12);
        // Extreme k on the boundary
        expectNumber(engine.evaluate(`=LARGE(A1:A${n}, ${n})`, r), 1, 1e-12);
        expectNumber(engine.evaluate(`=SMALL(A1:A${n}, ${n})`, r), n, 1e-12);
    }
});

test('LARGE / SMALL / PERCENTILE handle duplicate values', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 7 },
        '0:1': { value_type: 'number', value: 7 },
        '0:2': { value_type: 'number', value: 7 },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'number', value: 2 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=LARGE(A1:C2, 1)', r), 7);
    expectNumber(engine.evaluate('=LARGE(A1:C2, 5)', r), 2);
    expectNumber(engine.evaluate('=SMALL(A1:C2, 1)', r), 2);
    expectNumber(engine.evaluate('=SMALL(A1:C2, 5)', r), 7);
    expectNumber(engine.evaluate('=PERCENTILE(A1:C2, 1)', r), 7);
    expectNumber(engine.evaluate('=PERCENTILE(A1:C2, 0)', r), 2);
    expectNumber(engine.evaluate('=PERCENTILE(A1:C2, 0.5)', r), 7);
});

test('LARGE / SMALL / PERCENTILE ignore text and blanks in ranges', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '0:1': { value_type: 'text', value: 'hello' },
        '1:0': { value_type: 'number', value: 20 },
        '1:1': { value_type: 'number', value: null },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    // Only 10 and 20 count: k=2 is the smallest = 10.
    expectNumber(engine.evaluate('=LARGE(A1:B2, 1)', r), 20);
    expectNumber(engine.evaluate('=LARGE(A1:B2, 2)', r), 10);
    expectNumber(engine.evaluate('=SMALL(A1:B2, 1)', r), 10);
    expectNumber(engine.evaluate('=PERCENTILE(A1:B2, 0.5)', r), 15);
    // k=3 with only 2 numeric values -> #NUM
    assert.equal(engine.evaluate('=LARGE(A1:B2, 3)', r), '#NUM!');
});

test('GAMMAINV inverts the gamma CDF', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // GAMMADIST(GAMMAINV(p, a, b), a, b, TRUE) must return p for any p.
    for (const p of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const x = engine.evaluate(`=GAMMAINV(${p}, 2, 3)`, r);
        const back = engine.evaluate(`=GAMMADIST(${x}, 2, 3, TRUE)`, r);
        expectNumber(back, p, 1e-6);
    }
    // Gamma(shape=2, scale=3) has mean = a*b = 6, so the median is below it.
    const med = engine.evaluate('=GAMMAINV(0.5, 2, 3)', r);
    assert.ok(med > 0 && med < 6, `median ${med} should be within (0, 6)`);
    assert.ok(engine.evaluate('=GAMMAINV(0.5, 2, 0)', r).startsWith('#NUM'), 'beta<=0 -> #NUM');
});

test('BETADIST / BETAINV are consistent inverses', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    // BETADIST(0.5, 2, 3) has a closed form: I_0.5(2,3) = 0.6875.
    expectNumber(engine.evaluate('=BETADIST(0.5, 2, 3)', r), 0.6875, 1e-9);
    // Round trip through the inverse.
    const x = engine.evaluate('=BETAINV(0.4, 2, 3)', r);
    const back = engine.evaluate(`=BETADIST(${x}, 2, 3)`, r);
    expectNumber(back, 0.4, 1e-6);
    // Shifted/scaled domain [A, B].
    const shifted = engine.evaluate('=BETAINV(0.5, 2, 3, 10, 20)', r);
    assert.ok(shifted > 10 && shifted < 20, 'BETAINV respects [A, B]');
    expectNumber(engine.evaluate('=BETADIST(10, 2, 3, 10, 20)', r), 0, 1e-9);
    expectNumber(engine.evaluate('=BETADIST(20, 2, 3, 10, 20)', r), 1, 1e-9);
});

test('LINEST / LOGEST fit regression coefficients', () => {
    // y = 2x + 1, x = 1..5
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 }, '0:1': { value_type: 'number', value: 3 },
        '1:0': { value_type: 'number', value: 2 }, '1:1': { value_type: 'number', value: 5 },
        '2:0': { value_type: 'number', value: 3 }, '2:1': { value_type: 'number', value: 7 },
        '3:0': { value_type: 'number', value: 4 }, '3:1': { value_type: 'number', value: 9 },
        '4:0': { value_type: 'number', value: 5 }, '4:1': { value_type: 'number', value: 11 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    const coefs = engine.evaluate('=LINEST(B1:B5, A1:A5, TRUE, FALSE)', r);
    expectNumber(coefs[0][0], 2, 1e-9); // slope
    expectNumber(coefs[0][1], 1, 1e-9); // intercept
    // Through-the-origin fit of a pure proportional line.
    const cells2 = makeCells({
        '0:0': { value_type: 'number', value: 1 }, '0:1': { value_type: 'number', value: 2 },
        '1:0': { value_type: 'number', value: 2 }, '1:1': { value_type: 'number', value: 4 },
        '2:0': { value_type: 'number', value: 3 }, '2:1': { value_type: 'number', value: 6 },
    });
    const r2 = resolverFrom(cells2);
    const forced = engine.evaluate('=LINEST(B1:B3, A1:A3, FALSE, FALSE)', r2);
    expectNumber(forced[0][0], 2, 1e-9);
});

test('LINEST statistics block reports the correct standard errors', () => {
    // Noisy data -- a perfect fit would drive every standard error to 0 and
    // hide the bug the row used to have.
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 2 }, '0:1': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 5 }, '1:1': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 4 }, '2:1': { value_type: 'number', value: 3 },
        '3:0': { value_type: 'number', value: 8 }, '3:1': { value_type: 'number', value: 4 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    const [coef, se, diag, fBlock, ss] = engine.evaluate('=LINEST(A1:A4, B1:B4, TRUE, TRUE)', r);

    // Row 1: slope, intercept (intercept last, as Excel does).
    expectNumber(coef[0], 1.7, 1e-9);
    expectNumber(coef[1], 0.5, 1e-9);
    // Row 2: the standard errors, sqrt(diag((X'X)^-1) * mse) in coefficient
    // order. This row used to invert the design matrix instead of X'X, so it
    // came back with one entry per observation (padded with nulls) and values
    // that had nothing to do with the fit.
    assert.equal(se.length, coef.length, `expected ${coef.length} standard errors`);
    expectNumber(se[0], 0.6557438524301997, 1e-9);
    expectNumber(se[1], 1.7958284996067961, 1e-9);
    // Row 3-5 unchanged by the fix.
    expectNumber(diag[0], 0.7706666666666668, 1e-9);
    expectNumber(diag[1], 1.4662878298615176, 1e-9);
    expectNumber(fBlock[0], 6.720930232558134, 1e-9);
    assert.equal(fBlock[1], 2);
    expectNumber(ss[0], 14.449999999999982, 1e-9);
    expectNumber(ss[1], 4.299999999999998, 1e-9);

    // Multi-predictor fit: the standard-error row must stay k-wide, k = 2
    // predictors + intercept.
    const multi = makeCells({
        '0:0': { value_type: 'number', value: 1 }, '0:1': { value_type: 'number', value: 1 }, '0:2': { value_type: 'number', value: 4 },
        '1:0': { value_type: 'number', value: 2 }, '1:1': { value_type: 'number', value: 1.2 }, '1:2': { value_type: 'number', value: 7 },
        '2:0': { value_type: 'number', value: 3 }, '2:1': { value_type: 'number', value: 0.9 }, '2:2': { value_type: 'number', value: 9 },
        '3:0': { value_type: 'number', value: 4 }, '3:1': { value_type: 'number', value: 1.1 }, '3:2': { value_type: 'number', value: 11 },
        '4:0': { value_type: 'number', value: 5 }, '4:1': { value_type: 'number', value: 0.8 }, '4:2': { value_type: 'number', value: 15 },
    });
    const rm = resolverFrom(multi);
    const [mcoef, mse2] = engine.evaluate('=LINEST(C1:C5, A1:B5, TRUE, TRUE)', rm);
    expectNumber(mcoef[0], 2.533333333333334, 1e-9);
    assert.equal(mse2.length, 3, 'three coefficients, three standard errors');
    expectNumber(mse2[0], 0.2666666666666671, 1e-9);
    expectNumber(mse2[1], 2.6666666666666794, 1e-9);
    expectNumber(mse2[2], 3.1608718909679343, 1e-9);

    // A through-the-origin fit has one coefficient, hence one standard error.
    const noConst = engine.evaluate('=LINEST(A1:A4, B1:B4, FALSE, TRUE)', r);
    assert.equal(noConst[0].length, 1);
    assert.equal(noConst[1].length, 1);
});

test('LINEST / LOGEST default their omitted optional arguments', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 2 }, '0:1': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 5 }, '1:1': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 4 }, '2:1': { value_type: 'number', value: 3 },
        '3:0': { value_type: 'number', value: 8 }, '3:1': { value_type: 'number', value: 4 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    const baseline = engine.evaluate('=LINEST(A1:A4, B1:B4, TRUE, FALSE)', r);
    const blankConst = engine.evaluate('=LINEST(A1:A4, B1:B4, , TRUE)', r);
    assert.deepEqual(blankConst[0], baseline[0],
        'an omitted const must default to TRUE, not to FALSE');
    assert.equal(blankConst[1].length, baseline[0].length);

    // A blank const cell is the same thing as an empty argument slot.
    const blankRef = makeCells({
        '0:0': { value_type: 'number', value: 2 }, '0:1': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 5 }, '1:1': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 4 }, '2:1': { value_type: 'number', value: 3 },
        '3:0': { value_type: 'number', value: 8 }, '3:1': { value_type: 'number', value: 4 },
        '0:2': { value_type: 'number', value: null },
    });
    const rb = resolverFrom(blankRef);
    assert.deepEqual(engine.evaluate('=LINEST(A1:A4, B1:B4, C1, TRUE)', rb)[0], baseline[0]);

    // Omitted known_xs and an omitted trailing const both fall back to the
    // default instead of being read as FALSE.
    const byIndex = engine.evaluate('=LINEST(A1:A4, , TRUE, FALSE)', r);
    assert.deepEqual(byIndex[0], baseline[0]);
    const trailingBlank = engine.evaluate('=LINEST(A1:A4, B1:B4, )', r);
    assert.deepEqual(trailingBlank, baseline);
    assert.deepEqual(engine.evaluate('=LINEST(A1:A4, )', r), baseline);

    // TREND / GROWTH share the same const slot.
    assert.deepEqual(engine.evaluate('=TREND(A1:A4, B1:B4, 5)', r), engine.evaluate('=TREND(A1:A4, B1:B4, 5, TRUE)', r));
    assert.deepEqual(engine.evaluate('=TREND(A1:A4, B1:B4, 5, )', r), engine.evaluate('=TREND(A1:A4, B1:B4, 5, TRUE)', r));
    const expCells = makeCells({
        '0:0': { value_type: 'number', value: 3 }, '0:1': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 6 }, '1:1': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 12 }, '2:1': { value_type: 'number', value: 3 },
        '3:0': { value_type: 'number', value: 24 }, '3:1': { value_type: 'number', value: 4 },
    });
    const re = resolverFrom(expCells);
    assert.deepEqual(engine.evaluate('=LOGEST(A1:A4, B1:B4, , FALSE)', re), engine.evaluate('=LOGEST(A1:A4, B1:B4, TRUE, FALSE)', re));
    assert.deepEqual(engine.evaluate('=GROWTH(A1:A4, B1:B4, 5)', re), engine.evaluate('=GROWTH(A1:A4, B1:B4, 5, TRUE)', re));
});

test('TREND / GROWTH predict at new x values', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 }, '0:1': { value_type: 'number', value: 3 },
        '1:0': { value_type: 'number', value: 2 }, '1:1': { value_type: 'number', value: 5 },
        '2:0': { value_type: 'number', value: 3 }, '2:1': { value_type: 'number', value: 7 },
        '3:0': { value_type: 'number', value: 4 }, '3:1': { value_type: 'number', value: 9 },
        '4:0': { value_type: 'number', value: 5 }, '4:1': { value_type: 'number', value: 11 },
        '0:2': { value_type: 'number', value: 6 },
        '1:2': { value_type: 'number', value: 7 },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    const trend = engine.evaluate('=TREND(B1:B5, A1:A5, C1:C2)', r);
    assert.deepEqual(trend.map(v => Math.round(v)), [13, 15]);
    // Exponential growth y = 3 * 2^x
    const expCells = makeCells({
        '0:0': { value_type: 'number', value: 1 }, '0:1': { value_type: 'number', value: 6 },
        '1:0': { value_type: 'number', value: 2 }, '1:1': { value_type: 'number', value: 12 },
        '2:0': { value_type: 'number', value: 3 }, '2:1': { value_type: 'number', value: 24 },
        '3:0': { value_type: 'number', value: 4 }, '3:1': { value_type: 'number', value: 48 },
        '4:0': { value_type: 'number', value: 5 }, '4:1': { value_type: 'number', value: 96 },
        '0:2': { value_type: 'number', value: 6 },
        '1:2': { value_type: 'number', value: 7 },
    });
    const r2 = resolverFrom(expCells);
    const growth = engine.evaluate('=GROWTH(B1:B5, A1:A5, C1:C2)', r2);
    assert.deepEqual(growth.map(v => Math.round(v)), [192, 384]);
    const logest = engine.evaluate('=LOGEST(B1:B5, A1:A5, TRUE, FALSE)', r2);
    expectNumber(logest[0][0], 2, 1e-9); // base m = 2
    expectNumber(logest[0][1], 3, 1e-9); // scale b = 3
});

// ── engineering ───────────────────────────────────────────────────────────

test('engineering base conversions', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=BIN2DEC(1010)', r), 10);
    assert.equal(engine.evaluate('=DEC2BIN(10)', r), '1010');
    expectNumber(engine.evaluate('=HEX2DEC("FF")', r), 255);
    assert.equal(engine.evaluate('=DEC2HEX(255)', r), 'FF');
    assert.equal(engine.evaluate('=OCT2BIN(7)', r), '111');
    assert.equal(engine.evaluate('=BIN2HEX(1111)', r), 'F');
});

test('engineering bitwise + complex + convert', () => {
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=BITAND(12, 10)', r), 8);
    expectNumber(engine.evaluate('=BITOR(12, 10)', r), 14);
    expectNumber(engine.evaluate('=BITLSHIFT(1, 4)', r), 16);
    expectNumber(engine.evaluate('=BITRSHIFT(16, 2)', r), 4);
    expectNumber(engine.evaluate('=IMABS("3+4i")', r), 5);
    assert.equal(engine.evaluate('=IMSUM("1+2i", "3-4i")', r), '4-2i');
    expectNumber(engine.evaluate('=CONVERT(1, "mi", "km")', r), 1.609344);
    expectNumber(engine.evaluate('=CONVERT(1, "kg", "lb")', r), 2.2046226218487757);
    expectNumber(engine.evaluate('=GESTEP(5, 3)', r), 1);
});

// ── named ranges ──────────────────────────────────────────────────────────

test('named ranges resolve in formulas', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 42 },
    });
    const engine = createFormulaEngine({ namedRanges: { TAX: 'A1' } });
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=TAX*2', r), 84);
});

// ── errors & limits ───────────────────────────────────────────────────────

test('unknown function returns #NAME?', () => {
    const engine = createFormulaEngine();
    assert.equal(engine.evaluate('=NOSUCHFUNC(1)', () => null), '#NAME?');
});

test('cycle detection prevents infinite recursion', () => {
    const cells = makeCells({
        '0:0': { value_type: 'formula', formula: 'A2' },
        '1:0': { value_type: 'formula', formula: 'A1' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    const result = engine.evaluate('=A1', r);
    assert.equal(result, '#CYCLE!');
});

test('formula counts include all categories', () => {
    const counts = getFormulaCounts();
    assert.ok(counts.TOTAL >= 229, `expected >= 229 formulas, got ${counts.TOTAL}`);
    for (const category of ['LOGICAL', 'LOOKUP', 'AGGREGATE', 'TEXT', 'DATE', 'MATH', 'TRIG', 'INFORMATION', 'FINANCIAL', 'STATISTICAL', 'ENGINEERING', 'ARRAY']) {
        assert.ok(counts[category] > 0, `missing formulas in ${category}`);
    }
});

test('every category formula is registered in the engine', () => {
    const engine = createFormulaEngine();
    for (const name of getAllFormulaNames()) {
        assert.ok(
            engine.functionRegistry.has(name),
            `function ${name} not registered`,
        );
    }
});

test('every registered function appears in a category exactly once', () => {
    // The reverse direction matters just as much: FORMULA_CATEGORIES is the list
    // the UI and getFormulaCounts() report, so an implemented function missing
    // from it is invisible to both -- twenty-two of them were, including XLOOKUP
    // and the whole dynamic-array family.
    const engine = createFormulaEngine();
    const names = getAllFormulaNames();
    const listed = new Set(names);
    const unlisted = [...engine.functionRegistry.keys()].filter(name => !listed.has(name));
    assert.deepEqual(unlisted, [], `not in FORMULA_CATEGORIES: ${unlisted.join(', ')}`);
    // A function in two categories is counted twice, which inflated the total.
    assert.equal(names.length, listed.size, `a function is listed twice in FORMULA_CATEGORIES`);
    assert.equal(getFormulaCounts().TOTAL, listed.size);
});

// ── diff engine ───────────────────────────────────────────────────────────

test('CellChangeTracker coalesces repeated changes', () => {
    const tracker = new CellChangeTracker();
    tracker.setChange(0, 0, 1, 2);
    tracker.setChange(0, 0, 2, 3);
    assert.equal(tracker.pendingCount, 1);
    const [change] = tracker.getPendingChanges();
    assert.equal(change.old, 1);
    assert.equal(change.new, 3);
});

test('computeCellDiff returns only changed cells', () => {
    const oldMap = makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'number', value: 2 },
    });
    const newMap = makeCells({
        '0:0': { value_type: 'number', value: 9 },
        '0:1': { value_type: 'number', value: 2 },
    });
    const diff = computeCellDiff(oldMap, newMap);
    assert.equal(diff.length, 1);
    assert.equal(diff[0].key, '0:0');
});

test('IncrementalRecalcEngine tracks transitive dependencies', () => {
    const recalc = new IncrementalRecalcEngine();
    // B2 = SUM(A1:A2), C1 = B2*2  => changing A1 affects B2 and C1
    recalc.registerFormula(1, 1, 'SUM(A1:A2)', extractRefs);
    recalc.registerFormula(0, 2, 'B2*2', extractRefs);
    const affected = recalc.getAffectedFormulas([{ row: 0, col: 0 }]);
    assert.ok(affected.has('1:1'), 'B2 should be affected');
    assert.ok(affected.has('0:2'), 'C1 should be affected transitively');
});

// ── client formula runtime ────────────────────────────────────────────────

test('ClientFormulaRuntime computes formulas against a live map', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '0:1': { value_type: 'number', value: 20 },
        '1:1': { value_type: 'formula', formula: 'SUM(A1:B1)', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    const results = runtime.recomputeAll();
    assert.ok(results.has('1:1'));
    expectNumber(results.get('1:1'), 30);
});

test('ClientFormulaRuntime recomputeAffected is incremental', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 10 },
        '1:1': { value_type: 'formula', formula: 'A1*2', value: null },
        '0:2': { value_type: 'formula', formula: 'B2+1', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    // Change A1 -> only B2 (1:1) and its transitive dependent C1 (0:2) recompute
    const results = runtime.recomputeAffected([{ row: 0, col: 0 }]);
    assert.ok(results.has('1:1'), 'B2 depends on A1');
    assert.ok(results.has('0:2'), 'C1 depends transitively on A1');
    expectNumber(results.get('1:1'), 20);
    expectNumber(results.get('0:2'), 21);
});

test('recomputeAffected works with numeric-keyed maps (production)', () => {
    // The workspace's live cell map is keyed by packed numeric keys
    // (row * 16384 + col), not "row:col" strings. recomputeAffected must
    // decode the engine's string keys back to {row, col} correctly — the
    // old numeric coercion produced NaN coordinates and silently skipped
    // every dependent formula on incremental edits.
    const MAX_COLUMNS = 16384;
    const key = (r, c) => r * MAX_COLUMNS + c;
    const cells = new Map();
    cells.set(key(0, 0), { value_type: 'number', value: 10 });
    cells.set(key(1, 1), { value_type: 'formula', formula: 'A1*2', value: null });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    cells.set(key(0, 0), { value_type: 'number', value: 21 });
    runtime.syncCells([{ row: 0, column: 0 }]);
    const results = runtime.recomputeAffected([{ row: 0, column: 0 }]);
    assert.ok(results.has(key(1, 1)), 'B2 must be recomputed when A1 changes');
    expectNumber(results.get(key(1, 1)), 42);
});

test('editing a formula cell recomputes its own result', () => {
    // Editing B1 = A1*4 must recompute B1's own value, not only its
    // dependents. Before this fix, getAffectedFormulas only discovered
    // downstream formulas, so the edited cell kept showing its raw formula.
    const MAX_COLUMNS = 16384;
    const key = (r, c) => r * MAX_COLUMNS + c;
    const cells = new Map();
    cells.set(key(0, 0), { value_type: 'number', value: 3 });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    // Simulate the workspace edit path: set the formula cell, register it,
    // then recompute affected cells for its own coordinate.
    cells.set(key(1, 0), { value_type: 'formula', formula: 'A1*4', value: null });
    runtime.recalc.registerFormula(1, 0, 'A1*4', extractRefs);
    const results = runtime.recomputeAffected([{ row: 1, column: 0 }]);
    assert.ok(results.has(key(1, 0)), 'the edited formula must recompute its own value');
    expectNumber(results.get(key(1, 0)), 12);
});

test('extractRefs finds cell references in formulas', () => {
    // A1:B2 expands to all four cells; C3 is a single ref.
    const refs = extractRefs('SUM(A1:B2)*C3');
    assert.deepEqual(refs.sort(), ['0:0', '0:1', '1:0', '1:1', '2:2']);
    assert.deepEqual(extractRefs('A1'), ['0:0']);
    assert.deepEqual(extractRefs('=1+2'), []);
});

// ── dynamic formatting ────────────────────────────────────────────────────

test('detectContentType identifies values', () => {
    assert.equal(detectContentType(42), 'number');
    // Plain numbers are never auto-classified as currency (magnitude-based
    // guessing misformats counts/IDs); only explicit currency strings are.
    assert.equal(detectContentType(1500), 'number');
    assert.equal(detectContentType('$1,200.50'), 'currency');
    assert.equal(detectContentType('50%'), 'percent');
    assert.equal(detectContentType('2024-01-15'), 'date');
    assert.equal(detectContentType('14:30'), 'time');
    assert.equal(detectContentType(true), 'boolean');
    assert.equal(detectContentType('hello'), 'text');
    assert.equal(detectContentType(null), 'blank');
});

test('formatSmartValue formats numbers with separators', () => {
    assert.equal(formatSmartValue(1234567), '1,234,567');
    assert.equal(formatSmartValue(1234.5), '1,234.5');
    // Explicit currency strings render with the currency style.
    assert.equal(formatSmartValue('$1,200.50'), '$1,200.50');
});

test('autoFitColumn measures widest content', () => {
    const cells = [
        { value: 'short', style: {} },
        { value: 'a much longer value', style: {} },
        { value: 'mid', style: {} },
    ];
    const width = autoFitColumn(cells);
    assert.ok(width >= 'a much longer value'.length + 2);
    assert.ok(width <= 50);
});

test('estimateCellWidth respects styles', () => {
    // The 8-char minimum floors short strings; use a long value so the bold
    // width penalty is observable above the floor.
    const plain = estimateCellWidth('a-very-long-value-here');
    const bold = estimateCellWidth('a-very-long-value-here', { bold: true });
    assert.ok(bold > plain);
});

// ── evaluateFormula convenience API ───────────────────────────────────────

test('evaluateFormula one-shot helper', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 5 },
    });
    const r = resolverFrom(cells);
    expectNumber(evaluateFormula('=A1*3', r), 15);
});

// ── LET / LAMBDA scoping ──────────────────────────────────────────────────

test('LET binds names then evaluates the final expression', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=LET(x, 5, x*2)', r), 10);
    expectNumber(e.evaluate('=LET(a, 3, b, 4, a*b+1)', r), 13);
    expectNumber(e.evaluate('=LET(x, 10, LET(y, 20, x+y))', r), 30);
});

test('LAMBDA creates invokable closures', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=LAMBDA(x, x*2)(21)', r), 42);
    expectNumber(e.evaluate('=LAMBDA(a, b, a+b)(3, 4)', r), 7);
    expectNumber(e.evaluate('=LAMBDA(x, x+1)(LAMBDA(y, y*2)(5))', r), 11);
});

test('LAMBDA bound via LET can be invoked by name', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=LET(f, LAMBDA(x, x*x), f(7))', r), 49);
    expectNumber(e.evaluate('=LET(f, LAMBDA(a, b, a-b), f(10, 4))', r), 6);
});

test('ISOMITTED distinguishes omitted from provided arguments', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    assert.equal(e.evaluate('=LAMBDA(x, ISOMITTED(x))()', r), true);
    assert.equal(e.evaluate('=LAMBDA(x, ISOMITTED(x))(5)', r), false);
});

// ── reference-aware information functions ─────────────────────────────────

test('ISREF inspects the raw reference', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    assert.equal(e.evaluate('=ISREF(A1)', r), true);
    assert.equal(e.evaluate('=ISREF(A1:B2)', r), true);
    assert.equal(e.evaluate('=ISREF(5)', r), false);
    assert.equal(e.evaluate('=ISREF("A1")', r), false);
});

test('ISFORMULA reports whether the referenced cell holds a formula', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 5, formula: '=1+1' },
        '1:0': { value_type: 'number', value: 7 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    assert.equal(e.evaluate('=ISFORMULA(A1)', r), true);
    assert.equal(e.evaluate('=ISFORMULA(A2)', r), false);
});

test('SHEET, SHEETS and INFO report the single-sheet workbook', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=SHEET()', r), 1);
    expectNumber(e.evaluate('=SHEETS()', r), 1);
    assert.equal(typeof e.evaluate('=INFO("system")', r), 'string');
});

test('SHEET and SHEETS accept the current sheet by name or reference', () => {
    // The workbook is single-sheet named "Sheet1". Naming it explicitly, in
    // any casing, or anchoring a reference on it must resolve to sheet 1
    // rather than #REF! (the comparison upper-cases the parsed name, so the
    // stored constant has to be upper-cased too).
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=SHEET("Sheet1")', r), 1);
    expectNumber(e.evaluate('=SHEET("SHEET1")', r), 1);
    expectNumber(e.evaluate('=SHEETS("Sheet1")', r), 1);
    expectNumber(e.evaluate('=SHEET(Sheet1!A1)', r), 1);
    expectNumber(e.evaluate('=SHEETS(Sheet1!A1)', r), 1);
    expectNumber(e.evaluate('=SHEET(Sheet1!A1:B2)', r), 1);
    expectNumber(e.evaluate('=SHEETS(Sheet1!A1:B2)', r), 1);
});

test('SHEET and SHEETS reject a sheet the workbook does not have', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    assert.equal(e.evaluate('=SHEET("Sheet2")', r), '#REF!');
    assert.equal(e.evaluate('=SHEETS("Sheet2")', r), '#REF!');
    assert.equal(e.evaluate('=SHEET(Sheet2!A1)', r), '#REF!');
    assert.equal(e.evaluate('=SHEETS(Sheet2!A1)', r), '#REF!');
    assert.equal(e.evaluate('=SHEETS(Sheet2!A1:B2)', r), '#REF!');
});

test('ISERROR/ISNA catch errors raised inside their argument', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    assert.equal(e.evaluate('=ISERROR(1/0)', r), true);
    assert.equal(e.evaluate('=ISERROR(5)', r), false);
    assert.equal(e.evaluate('=ISERROR(NA())', r), true);
    assert.equal(e.evaluate('=ISNA(NA())', r), true);
    assert.equal(e.evaluate('=ISNA(1/0)', r), false);
    assert.equal(e.evaluate('=ISNA(5)', r), false);
});

test('ISEVEN/ISODD truncate their argument toward zero', () => {
    // Excel truncates a non-integer argument the way TRUNC does and tests the
    // integer part. Math.floor rounded a negative away from zero instead, so
    // ISEVEN(-1.5) tested -2 and answered TRUE where Excel tests -1.
    const e = createFormulaEngine();
    const r = resolverFrom(new Map());
    assert.equal(e.evaluate('=ISEVEN(-1.5)', r), false);
    assert.equal(e.evaluate('=ISODD(-1.5)', r), true);
    assert.equal(e.evaluate('=ISEVEN(-2)', r), true);
    assert.equal(e.evaluate('=ISODD(-3)', r), true);
    assert.equal(e.evaluate('=ISEVEN(2.5)', r), true);
    assert.equal(e.evaluate('=ISODD(3.5)', r), true);
    assert.equal(e.evaluate('=ISEVEN(0)', r), true);
});

// ── lookup fixes ──────────────────────────────────────────────────────────

test('LOOKUP returns the largest value <= lookup (last match)', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:1': { value: 10 },
        '1:0': { value: 2 }, '1:1': { value: 20 },
        '2:0': { value: 3 }, '2:1': { value: 30 },
        '3:0': { value: 4 }, '3:1': { value: 40 },
        '4:0': { value: 5 }, '4:1': { value: 50 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=LOOKUP(3, A1:A5, B1:B5)', r), 30);
    expectNumber(e.evaluate('=LOOKUP(3.5, A1:A5, B1:B5)', r), 30);
    expectNumber(e.evaluate('=LOOKUP(100, A1:A5, B1:B5)', r), 50);
});

test('XLOOKUP supports match modes, wildcards and not-found', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:1': { value: 10 }, '0:3': { value: 'item-1' },
        '1:0': { value: 2 }, '1:1': { value: 20 }, '1:3': { value: 'item-2' },
        '2:0': { value: 3 }, '2:1': { value: 30 }, '2:3': { value: 'item-3' },
        '3:0': { value: 4 }, '3:1': { value: 40 }, '3:3': { value: 'item-4' },
        '4:0': { value: 5 }, '4:1': { value: 50 }, '4:3': { value: 'item-5' },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=XLOOKUP(3, A1:A5, B1:B5)', r), 30);
    // exact or next larger
    expectNumber(e.evaluate('=XLOOKUP(2.5, A1:A5, B1:B5, "nf", 1)', r), 30);
    // wildcard: first row whose text starts with item-3, ignoring case
    expectNumber(e.evaluate('=XLOOKUP("item-3*", D1:D5, A1:A5, "nf", 2)', r), 3);
    expectNumber(e.evaluate('=XLOOKUP("ITEM-3*", D1:D5, A1:A5, "nf", 2)', r), 3);
    // a `~` escapes the wildcard, so this looks for the literal text "*"
    // rather than matching every row
    assert.equal(e.evaluate('=XLOOKUP("~*", D1:D5, A1:A5, "nf", 2)', r), 'nf');
    // not found
    assert.equal(e.evaluate('=XLOOKUP(99, A1:A5, B1:B5, "missing")', r), 'missing');
});

test('XLOOKUP propagates a computed array error but keeps a reference error cell', () => {
    // A1:A5 with an error cell at A5, the shape the shared fixture uses.
    const cells = makeCells({
        '0:0': { value: 1 }, '1:0': { value: 2 }, '2:0': { value: 3 },
        '3:0': { value: 'x' }, '4:0': { formula: '1/0' },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    // A *computed* scalar error in the lookup or return array propagates
    // eagerly, like every other lookup's array argument. It used to become a
    // 1x1 vector that matched nothing, answering #N/A where Excel and the
    // server engine answer the error.
    assert.equal(e.evaluate('=XLOOKUP(1, SUM(A1:A5), 1)', r), '#DIV/0!');
    assert.equal(e.evaluate('=XLOOKUP(1, 1, SUM(A1:A5))', r), '#DIV/0!');
    assert.equal(e.evaluate('=XLOOKUP(1, SUM(A1:A5), SUM(A1:A5))', r), '#DIV/0!');
    assert.equal(e.evaluate('=XLOOKUP(1, 1/0, 1)', r), '#DIV/0!');
    // A plain reference -- and a unary-plus identity over one -- keeps the
    // error as a *cell*, so it is searched and simply fails to match.
    assert.equal(e.evaluate('=XLOOKUP(1, A5, 1)', r), '#N/A');
    assert.equal(e.evaluate('=XLOOKUP(1, +A5, 1)', r), '#N/A');
    // Unary minus computes a value, so the error propagates.
    assert.equal(e.evaluate('=XLOOKUP(1, -A5, 1)', r), '#DIV/0!');
});

test('XLOOKUP reads a range if_not_found through the scalar slot', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '1:0': { value: 2 }, '2:0': { value: 3 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    // if_not_found is one value, so a multi-cell range reads through the
    // pooled rule as #VALUE!; returning the matrix left the client engine out
    // of step with the server engine on the same argument.
    assert.equal(e.evaluate('=XLOOKUP(0, 1, 0, A1:A3)', r), '#VALUE!');
    // A single cell and a computed scalar are still the fallback value.
    expectNumber(e.evaluate('=XLOOKUP(0, 1, 0, A1)', r), 1);
    expectNumber(e.evaluate('=XLOOKUP(0, 1, 0, SUM(A1:A3))', r), 6);
});

test('OFFSET returns a scalar for a 1x1 block', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '1:0': { value: 2 }, '2:0': { value: 3 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=OFFSET(A1, 2, 0)', r), 3);
    expectNumber(e.evaluate('=OFFSET(A1, 0, 0)', r), 1);
});

// ── array function fixes ──────────────────────────────────────────────────

test('FILTER keeps rows whose include value is truthy', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:4': { value: true },
        '1:0': { value: 2 }, '1:4': { value: false },
        '2:0': { value: 3 }, '2:4': { value: true },
        '3:0': { value: 4 }, '3:4': { value: false },
        '4:0': { value: 5 }, '4:4': { value: true },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    assert.deepEqual(e.evaluate('=FILTER(A1:A5, E1:E5)', r), [[1], [3], [5]]);
});

test('WRAPROWS/WRAPCOLS reject a wrap count below 1 and truncate a fraction', () => {
    // The raw wrap_count used to be the loop step, so a zero or a negative
    // -- WRAPROWS(A1:A4, 0), WRAPROWS(A1:A4, -1) -- spun forever, and a
    // fractional count left a row whose length was not a whole number of
    // cells. Excel returns #NUM! below 1 and truncates a fraction toward zero.
    const cells = makeCells({
        '0:0': { value: 1 }, '1:0': { value: 2 },
        '2:0': { value: 3 }, '3:0': { value: 4 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    assert.equal(e.evaluate('=WRAPROWS(A1:A4, 0)', r), '#NUM!');
    assert.equal(e.evaluate('=WRAPROWS(A1:A4, -1)', r), '#NUM!');
    assert.equal(e.evaluate('=WRAPCOLS(A1:A4, 0)', r), '#NUM!');
    assert.equal(e.evaluate('=WRAPCOLS(A1:A4, -2)', r), '#NUM!');
    // A fraction below one truncates to zero, which is the same #NUM!.
    assert.equal(e.evaluate('=WRAPROWS(A1:A4, 0.9)', r), '#NUM!');
    // A whole number wraps a whole number of cells, as before. A column
    // range reaches the function as a column matrix, so each wrapped row
    // holds the cell arrays it was built from.
    assert.deepEqual(e.evaluate('=WRAPROWS(A1:A4, 2)', r), [[[1], [2]], [[3], [4]]]);
    // A fractional count truncates toward zero, so 2.9 wraps by 2 rather than
    // leaving a two-and-a-bit-cell row.
    assert.deepEqual(e.evaluate('=WRAPROWS(A1:A4, 2.9)', r), [[[1], [2]], [[3], [4]]]);
    assert.deepEqual(e.evaluate('=WRAPCOLS(A1:A4, 2.9)', r), [[[1], [3]], [[2], [4]]]);
});

test('dynamic-array functions bound what they materialise', () => {
    // A row/column count or a span is an unrestricted double, so a formula is
    // untrusted input: SEQUENCE(1e9) etc.
    // The following calls used to allocate until the process died instead of
    // returning promptly with #NUM! (Excel's own "array is too large").
    const e = createFormulaEngine();
    const r = () => null;
    assert.equal(e.evaluate('=SEQUENCE(1e9)', r), '#NUM!');
    assert.equal(e.evaluate('=SEQUENCE(100000, 100000)', r), '#NUM!');
    assert.equal(e.evaluate('=RANDARRAY(1e9)', r), '#NUM!');
    assert.equal(e.evaluate('=RANDARRAY(100000, 100000)', r), '#NUM!');
    assert.equal(e.evaluate('=EXPAND(SEQUENCE(3), 1e9, 1e9)', r), '#NUM!');
    assert.equal(e.evaluate('=EXPAND(SEQUENCE(3), 1e9)', r), '#NUM!');
    // OFFSET builds its block from the height and width too.
    assert.equal(e.evaluate('=OFFSET(A1, 0, 0, 100000, 100000)', r), '#NUM!');
    assert.equal(e.evaluate('=OFFSET(A1, 0, 0, 1e9, 1e9)', r), '#NUM!');
    // A result the engine can honour still computes, so the bound is a bound,
    // a negative or zero rows argument already yields an empty array rather
    // than an error.
    assert.equal(e.evaluate('=SEQUENCE(1000, 1000)', r).length, 1000);
    assert.deepEqual(e.evaluate('=SEQUENCE(-1)', r), []);
    // RANDARRAY requires the minimum to be strictly below the maximum; the
    // generator used to invert the range instead of reporting #VALUE!.
    assert.deepEqual(e.evaluate('=RANDARRAY(2, 1, 0, 1)', r).length, 2);
    assert.equal(e.evaluate('=RANDARRAY(3, 3, 5, 1)', r), '#VALUE!');
    assert.equal(e.evaluate('=RANDARRAY(3, 3, 1, 1)', r), '#VALUE!');
});

test('TAKE and DROP read a negative count from the end of the array', () => {
    // A negative count takes (TAKE) or drops (DROP) from the end of the array,
    // as Excel does. The raw slice treated every count as a from-the-start
    // offset, so TAKE(A1:A5, -2) returned the first three rows instead of the
    // last two and DROP(A1:A5, -2) dropped the first two rows of A1:A5.
    const cells = makeCells({
        '0:0': { value: 1 }, '1:0': { value: 2 }, '2:0': { value: 3 },
        '3:0': { value: 4 }, '4:0': { value: 5 },
    });
    const e = createFormulaEngine();
    const r = resolverFrom(cells);
    // A range reaches TAKE/DROP as a column matrix, so each row is a cell
    // array.
    assert.deepEqual(e.evaluate('=TAKE(A1:A5, 2)', r), [[1], [2]]);
    assert.deepEqual(e.evaluate('=TAKE(A1:A5, -2)', r), [[4], [5]]);
    assert.deepEqual(e.evaluate('=DROP(A1:A5, 2)', r), [[3], [4], [5]]);
    // Dropping the last two rows leaves the first three.
    assert.deepEqual(e.evaluate('=DROP(A1:A5, -2)', r), [[1], [2], [3]]);
});

// ── financial fixes ───────────────────────────────────────────────────────

test('IRR/MIRR/XNPV accept cell ranges', () => {
    const cells = makeCells({
        '0:0': { value: -1000 }, '0:1': { value: 45292 },
        '1:0': { value: 300 }, '1:1': { value: 45657 },
        '2:0': { value: 400 }, '2:1': { value: 46022 },
        '3:0': { value: 500 },
        '4:0': { value: 600 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    const irr = e.evaluate('=IRR(A1:A5)', r);
    assert.equal(typeof irr, 'number');
    assert.ok(irr > 0.1 && irr < 0.3, `IRR out of range: ${irr}`);
    const mirr = e.evaluate('=MIRR(A1:A4, 0.1, 0.12)', r);
    assert.ok(mirr > 0.05 && mirr < 0.15, `MIRR out of range: ${mirr}`);
    const xnpv = e.evaluate('=XNPV(0.1, A1:A3, B1:B3)', r);
    assert.equal(typeof xnpv, 'number');
    assert.ok(xnpv < 0, `XNPV should be negative: ${xnpv}`);
});

test('RATE converges to the annuity rate', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=RATE(12, -88.85, 1000)', r), 0.01, 1e-4);
});

// ── engineering fixes ─────────────────────────────────────────────────────

test('BESSELY matches scipy reference values', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    const y0 = e.evaluate('=BESSELY(1.5, 0)', r);
    expectNumber(y0, 0.38244892379775886, 1e-9);
    const y1 = e.evaluate('=BESSELY(1.5, 1)', r);
    expectNumber(y1, -0.4123086269739113, 1e-6);
    const y2 = e.evaluate('=BESSELY(1.5, 2)', r);
    expectNumber(y2, -0.9321937597629739, 1e-6);
    // Large-x asymptotic behaviour stays correct
    const y0b = e.evaluate('=BESSELY(10, 0)', r);
    expectNumber(y0b, 0.05567116728359934, 1e-9);
    const y2b = e.evaluate('=BESSELY(10, 2)', r);
    expectNumber(y2b, -0.005868082442208563, 1e-8);
});

test('BESSELJ/BESSELY answer #NUM! past the range the series can hold', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // A term of the 40-term series overflows the doubles out here, which used
    // to leak a NaN into the cell; an overflowing double is not a cell value.
    assert.equal(e.evaluate('=BESSELJ(281474976710655, 0)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELY(281474976710655, 0)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELJ(1e308, 0)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELY(1e308, 0)', r), '#NUM!');
    // The Y recurrence runs to a NaN at a huge order; the J series needs no
    // loop at all there, since every factorial past 170! is already +inf.
    assert.equal(e.evaluate('=BESSELY(1, 1000000)', r), '#NUM!');
    expectNumber(e.evaluate('=BESSELJ(1, 1000000)', r), 0);
    // The order rules the server engine mirrors: a negative order is #NUM!,
    // Y past x = 0 is #NUM!, J at x = 0 is 1 or 0, a fractional order floors,
    // and an order or an argument no double can hold is #NUM! not a crash.
    assert.equal(e.evaluate('=BESSELJ(1.5, -1)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELY(1.5, -1)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELY(0, 0)', r), '#NUM!');
    expectNumber(e.evaluate('=BESSELJ(0, 0)', r), 1);
    expectNumber(e.evaluate('=BESSELJ(0, 3)', r), 0);
    expectNumber(e.evaluate('=BESSELJ(1.5, 2.9)', r), 0.2320876721442147, 1e-9);
    assert.equal(e.evaluate('=BESSELJ(1, 1e400)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELY(1, 1e400)', r), '#NUM!');
    assert.equal(e.evaluate('=BESSELJ(1e400, 0)', r), '#NUM!');
});

test('complex parsing keeps a bare imaginary coefficient imaginary', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // "4i" is 0+4i. The old regex let its optional real group swallow the
    // coefficient, so IMREAL was 4 and IMAGINARY was 1.
    expectNumber(e.evaluate('=IMREAL("4i")', r), 0);
    expectNumber(e.evaluate('=IMAGINARY("4i")', r), 4);
    expectNumber(e.evaluate('=IMABS("4i")', r), 4);
    assert.equal(e.evaluate('=IMCONJUGATE("4i")', r), '-4i');
    expectNumber(e.evaluate('=IMAGINARY("-4i")', r), -4);
    // A full form still parses term-by-term...
    expectNumber(e.evaluate('=IMAGINARY("3-4i")', r), -4);
    // ...and a plain real is a+0i, as Excel reads it.
    expectNumber(e.evaluate('=IMREAL("3")', r), 3);
    assert.equal(e.evaluate('=IMSUM("4i", "1")', r), '1+4i');
});

test('complex results keep the i/j suffix of their input', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // Microsoft documents every IM* function as accepting "x+yi or x+yj", and
    // the suffix belongs to the value's notation rather than the function, so
    // it has to survive the call. formatComplex used to hard-code "i", which
    // silently rewrote a j input: IMCONJUGATE("3-4j") gave "3+4i".
    assert.equal(e.evaluate('=IMCONJUGATE("3-4j")', r), '3+4j');
    assert.equal(e.evaluate('=IMCONJUGATE("4j")', r), '-4j');
    assert.equal(e.evaluate('=IMCONJUGATE("3+4i")', r), '3-4i');
    assert.equal(e.evaluate('=IMSUM("1+2j", "3-4j")', r), '4-2j');
    assert.equal(e.evaluate('=IMDIV("1+1j", "1-1j")', r), 'j');
    // A real answer carries no suffix at all.
    assert.equal(e.evaluate('=IMSUM("3+4j", "-3-4j")', r), '0');
    assert.equal(e.evaluate('=IMPRODUCT("1+j", "1-j")', r), '2');
});

test('IMARGUMENT raises #DIV/0! for a zero complex number', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // Excel documents 0+0i as #DIV/0!; atan2(0, 0) used to answer 0 instead.
    assert.equal(e.evaluate('=IMARGUMENT("0")', r), '#DIV/0!');
    assert.equal(e.evaluate('=IMARGUMENT("0+0i")', r), '#DIV/0!');
    // Any non-zero value still reports its angle.
    expectNumber(e.evaluate('=IMARGUMENT("1")', r), 0);
    expectNumber(e.evaluate('=IMARGUMENT("1+i")', r), Math.PI / 4);
});

test('complex results print each part to 15 significant digits', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // Excel renders each part to at most 15 significant digits, so the binary
    // noise of 0.1 + 0.2 never reaches the text.
    assert.equal(e.evaluate('=IMSUM("0.1", "0.2")', r), '0.3');
    assert.equal(e.evaluate('=IMSUM("0.1i", "0.2i")', r), '0.3i');
    assert.equal(e.evaluate('=IMDIV("1", "3")', r), '0.333333333333333');
    // Whole and unit coefficients keep their existing spelling.
    assert.equal(e.evaluate('=IMSUM("1+2i", "3-4i")', r), '4-2i');
    assert.equal(e.evaluate('=IMCONJUGATE("3-4j")', r), '3+4j');
});

test('IMSUB subtracts two complex numbers', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // IMSUB was simply missing from the engineering set.
    assert.equal(e.evaluate('=IMSUB("13+4i", "5+3i")', r), '8+i');
    assert.equal(e.evaluate('=IMSUB("3+4j", "1+2j")', r), '2+2j');
    assert.equal(e.evaluate('=IMSUB("5", "2i")', r), '5-2i');
    assert.equal(e.evaluate('=IMSUB("1", "1")', r), '0');
    // Arity is enforced like the other binary complex functions.
    assert.equal(e.evaluate('=IMSUB("1")', r), '#VALUE!');
    assert.equal(e.evaluate('=IMSUB("1", "2", "3")', r), '#VALUE!');
});

test('complex trigonometry and hyperbolic functions match their identities', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // The IMCOS/IMSIN/IMTAN family and its reciprocals and hyperbolic forms
    // were simply absent, so every call was #NAME?.
    assert.equal(e.evaluate('=IMCOS("0")', r), '1');
    assert.equal(e.evaluate('=IMSIN("0")', r), '0');
    assert.equal(e.evaluate('=IMTAN("0")', r), '0');
    assert.equal(e.evaluate('=IMCOSH("0")', r), '1');
    assert.equal(e.evaluate('=IMSINH("0")', r), '0');
    assert.equal(e.evaluate('=IMTANH("0")', r), '0');
    assert.equal(e.evaluate('=IMSEC("0")', r), '1');
    assert.equal(e.evaluate('=IMSECH("0")', r), '1');
    // cos(i) is cosh(1); sinh(i) is i sin(1); cosh(i) is cos(1); sinh(i) is i sin(1).
    assert.equal(e.evaluate('=IMCOS("i")', r), '1.54308063481524');
    assert.equal(e.evaluate('=IMSIN("i")', r), '1.1752011936438i');
    assert.equal(e.evaluate('=IMCOSH("i")', r), '0.54030230586814');
    assert.equal(e.evaluate('=IMSINH("i")', r), '0.841470984807897i');
    // The reciprocal family is the reciprocal of its partner.
    assert.equal(e.evaluate('=IMCOT("1+i")', r), '0.217621561854403-0.868014142895925i');
    assert.equal(e.evaluate('=IMSEC("1+i")', r), '0.498337030555187+0.591083841721045i');
    assert.equal(e.evaluate('=IMCSCH("1+i")', r), '0.303931001628426-0.621518017170428i');
    // A j-suffixed input keeps its notation, like the rest of the IM* family.
    assert.equal(e.evaluate('=IMCOS("0j")', r), '1');
    assert.equal(e.evaluate('=IMSIN("0+1j")', r), '1.1752011936438j');
    assert.equal(e.evaluate('=IMTANH("1+1j")', r), '1.08392332733869+0.271752585319512j');
    // Arity is enforced like the rest of the family.
    assert.equal(e.evaluate('=IMCOS()', r), '#VALUE!');
    assert.equal(e.evaluate('=IMSIN("1", "2")', r), '#VALUE!');
});

test('CONVERT reaches the decimal bit units', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // The decimal bit units were spelled with lower-case letters in the unit
    // table while CONVERT upper-cases both its arguments before matching, so
    // they were unreachable and every one of these was #N/A.
    expectNumber(e.evaluate('=CONVERT(1, "kbit", "bit")', r), 1000);
    expectNumber(e.evaluate('=CONVERT(1, "Mbit", "bit")', r), 1e6);
    expectNumber(e.evaluate('=CONVERT(1, "Gbit", "bit")', r), 1e9);
    expectNumber(e.evaluate('=CONVERT(1, "Tbit", "bit")', r), 1e12);
    // The binary units still resolve to their (larger) powers of two.
    expectNumber(e.evaluate('=CONVERT(1, "Kibit", "bit")', r), 1024);
    expectNumber(e.evaluate('=CONVERT(1000, "bit", "kbit")', r), 1);
});

test('CONVERT distinguishes decimal KB from binary KIB', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // KB is the conventional decimal kilobyte (1000 bytes = 8000 bits) and
    // KIB the binary kibibyte (1024 bytes = 8192 bits). They shared one entry,
    // so the decimal unit had no spelling of its own.
    expectNumber(e.evaluate('=CONVERT(1, "KB", "bit")', r), 8000);
    expectNumber(e.evaluate('=CONVERT(1, "KIB", "bit")', r), 8192);
    expectNumber(e.evaluate('=CONVERT(1, "MB", "bit")', r), 8e6);
    expectNumber(e.evaluate('=CONVERT(1, "MIB", "bit")', r), 8388608);
    expectNumber(e.evaluate('=CONVERT(1, "GB", "bit")', r), 8e9);
    expectNumber(e.evaluate('=CONVERT(1, "TB", "bit")', r), 8e12);
    expectNumber(e.evaluate('=CONVERT(1, "KB", "KIB")', r), 8000 / 8192);
});

test('CONVERT reads the energy unit "e" as the erg', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // Excel's energy unit "e" is the erg, i.e. 1e-7 J. The table had 1e-18
    // against it while spelling the erg correctly as "erg" right beside it.
    expectNumber(e.evaluate('=CONVERT(1, "e", "J")', r), 1e-7);
    expectNumber(e.evaluate('=CONVERT(1, "erg", "J")', r), 1e-7);
    expectNumber(e.evaluate('=CONVERT(1, "erg", "e")', r), 1);
    expectNumber(e.evaluate('=CONVERT(1, "J", "e")', r), 1e7);
});

test('CONVERT uses Excel factors for at, cal and m/h', () => {
    const r = resolverFrom(new Map());
    const e = createFormulaEngine();
    // Excel documents "at" as an alias of the standard atmosphere, so it is
    // 101325 Pa; the table held the technical atmosphere (98066.5 Pa).
    expectNumber(e.evaluate('=CONVERT(1, "at", "Pa")', r), 101325);
    expectNumber(e.evaluate('=CONVERT(1, "atm", "at")', r), 1);
    // Excel's "cal" is the IT calorie, 4.1868 J; the table held the
    // thermodynamic calorie (4.184 J).
    expectNumber(e.evaluate('=CONVERT(100, "cal", "J")', r), 418.68);
    expectNumber(e.evaluate('=CONVERT(1, "calorie", "J")', r), 4.1868);
    // Excel's "m/h" is metres per hour, distinct from "mph" (miles/hour);
    // the table gave "m/h" the mph factor.
    expectNumber(e.evaluate('=CONVERT(3600, "m/h", "m/s")', r), 1);
    expectNumber(e.evaluate('=CONVERT(1, "m/hr", "m/s")', r), 1 / 3600);
    expectNumber(e.evaluate('=CONVERT(1, "mph", "m/s")', r), 0.44704);
    expectNumber(e.evaluate('=CONVERT(1, "mi/h", "m/s")', r), 0.44704);
});

// ── aggregate & math range fixes ──────────────────────────────────────────

test('SUMIFS/COUNTIFS/AVERAGEIFS stay correct with multiple criteria', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:1': { value: 10 },
        '1:0': { value: 2 }, '1:1': { value: 20 },
        '2:0': { value: 3 }, '2:1': { value: 30 },
        '3:0': { value: 4 }, '3:1': { value: 40 },
        '4:0': { value: 5 }, '4:1': { value: 50 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    // Sum of A where B > 25 => 3 + 4 + 5 = 12
    expectNumber(e.evaluate('=SUMIFS(A1:A5, B1:B5, ">25")', r), 12);
    // Count of A where A > 2 AND B < 50 => 3, 4 => 2
    expectNumber(e.evaluate('=COUNTIFS(A1:A5, ">2", B1:B5, "<50")', r), 2);
    // Average of A where B >= 30 => (3+4+5)/3 = 4
    expectNumber(e.evaluate('=AVERAGEIFS(A1:A5, B1:B5, ">=30")', r), 4);
});

test('SUMSQ and SUMX2MY2 flatten range arguments', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:1': { value: 1 },
        '1:0': { value: 2 }, '1:1': { value: 2 },
        '2:0': { value: 3 }, '2:1': { value: 3 },
    });
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    expectNumber(e.evaluate('=SUMSQ(A1:A3)', r), 14);
    expectNumber(e.evaluate('=SUMX2MY2(A1:A3, B1:B3)', r), 0);
    expectNumber(e.evaluate('=SUMX2PY2(A1:A3, B1:B3)', r), 28);
});

// ── incremental recalc + shadow index fixes ───────────────────────────────

test('recomputeAffected accepts the workspace {row, column} shape', () => {
    // The workspace edits cells with {row, column}; getAffectedFormulas used
    // to read change.col (undefined) and never find dependents, silently
    // skipping client-side recompute on every edit.
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 2 },
        '1:0': { value_type: 'formula', formula: 'A1*2', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    cells.set('0:0', { value_type: 'number', value: 3 });
    runtime.syncCells([{ row: 0, column: 0 }]);
    const results = runtime.recomputeAffected([{ row: 0, column: 0 }]);
    assert.ok(results.has('1:0'), 'B1 must be recomputed when A1 changes');
    expectNumber(results.get('1:0'), 6);
});

test('shadow index stays fresh across edits, formats and undo/redo', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'number', value: 2 },
        '1:0': { value_type: 'number', value: 3 },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();

    // Read through the runtime resolver (numeric-keyed shadow index).
    const read = (row, col) => runtime._resolver(null, row, col);
    expectNumber(read(0, 0).value, 1);

    // Value edit replaces the object; syncCells must refresh the index.
    cells.set('0:0', { value_type: 'number', value: 42 });
    runtime.syncCells([{ row: 0, column: 0 }]);
    expectNumber(read(0, 0).value, 42);

    // Style-only patch (applyFormat path) also replaces the object.
    cells.set('0:1', { value_type: 'number', value: 2, style: { bold: true } });
    runtime.syncCells([{ row: 0, column: 1 }]);
    assert.equal(read(0, 1).style.bold, true);

    // Undo/redo path: applyCellsLocally replaces several objects at once.
    const redo = [
        { row: 1, column: 0, value_type: 'number', value: 99 },
        { row: 0, column: 0, value_type: 'number', value: 7 },
    ];
    for (const cell of redo) {
        cells.set(`${cell.row}:${cell.column}`, { ...cell });
    }
    runtime.syncCells(redo);
    expectNumber(read(1, 0).value, 99);
    expectNumber(read(0, 0).value, 7);

    // A deleted cell (blanked) is removed from the shadow index.
    cells.delete('0:1');
    runtime.syncCells([{ row: 0, column: 1 }]);
    assert.equal(read(0, 1), null);
});

test('value edits skip the full re-index and still recompute dependents', () => {
    // Regression guard for the workspace optimization: a plain value edit no
    // longer calls indexFormulas() (O(n) over the sheet); recomputeAffected
    // alone must find the dependents via the {row, column} normalization.
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 5 },
        '2:2': { value_type: 'formula', formula: 'A1+1', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    cells.set('0:0', { value_type: 'number', value: 10 });
    runtime.syncCells([{ row: 0, column: 0 }]);
    const results = runtime.recomputeAffected([{ row: 0, column: 0 }]);
    expectNumber(results.get('2:2'), 11);
});

test('recomputeAll rebuilds the shadow index after bulk loads', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'formula', formula: 'A1*10', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    const results = runtime.recomputeAll();
    expectNumber(results.get('0:1'), 10);
    // New cells added after construction are visible to the resolver.
    cells.set('5:5', { value_type: 'number', value: 123 });
    runtime.indexFormulas();
    expectNumber(runtime._resolver(null, 5, 5).value, 123);
});

test('large range aggregates read flat without a 2D matrix', () => {
    // 20k cells: SUM must compute the correct total (the deferred RANGE_REF
    // path reads the range once, flat, instead of building a 2D matrix).
    const cells = new Map();
    for (let i = 0; i < 20000; i++) {
        cells.set(`${i}:0`, { value_type: 'number', value: i + 1 });
    }
    const r = resolverFrom(cells);
    const e = createFormulaEngine();
    const total = (20000 * 20001) / 2;
    expectNumber(e.evaluate('=SUM(A1:A20000)', r), total);
    expectNumber(e.evaluate('=COUNT(A1:A20000)', r), 20000);
    expectNumber(e.evaluate('=MAX(A1:A20000)', r), 20000);
    expectNumber(e.evaluate('=MIN(A1:A20000)', r), 1);
    expectNumber(e.evaluate('=COUNTIF(A1:A20000, ">10000")', r), 10000);
});

// ── column-major rangeReader fast path ───────────────────────────────────
// The column-major store under test is the shared implementation
// (formula-engine/column-store.js) that the app's ClientFormulaRuntime and
// the bench harness also use.

test('rangeReader fast path returns identical results to the resolver path', () => {
    const cells = makeCells({
        '0:0': { value: 10 }, '0:1': { value: 20 },
        '1:0': { value: 30 }, '1:1': { value: 40 },
        '2:0': { value: 50 }, '2:1': { value: 'hi' },
    });
    const store = createColumnStore(cells);
    const fast = createFormulaEngine({ disableCache: true, rangeReader: store.rangeReader });
    const slow = createFormulaEngine({ disableCache: true });
    const formulas = [
        '=SUM(A1:B3)', '=AVERAGE(A1:B3)', '=COUNT(A1:B3)', '=COUNTA(A1:B3)',
        '=MIN(A1:B3)', '=MAX(A1:B3)', '=STDEV(A1:B3)', '=MEDIAN(A1:B3)',
        '=VLOOKUP(30, A1:B3, 2, FALSE)', '=SUMPRODUCT(A1:B3)',
        '=COUNTIF(A1:B3, ">20")', '=AVERAGEIFS(A1:A3, B1:B3, ">0")',
    ];
    for (const formula of formulas) {
        const a = fast.evaluate(formula, store.resolver);
        const b = slow.evaluate(formula, store.resolver);
        assert.deepEqual(a, b, `rangeReader changed result for ${formula}`);
    }
});

test('rangeReader handles single-column and multi-column shapes', () => {
    const cells = makeCells({
        '0:0': { value: 1 }, '0:1': { value: 5 },
        '1:0': { value: 2 }, '1:1': { value: 6 },
        '2:0': { value: 3 },
    });
    const store = createColumnStore(cells);
    const fast = createFormulaEngine({ disableCache: true, rangeReader: store.rangeReader });
    expectNumber(fast.evaluate('=SUM(A1:A3)', store.resolver), 6);
    expectNumber(fast.evaluate('=SUM(A1:B2)', store.resolver), 14);
    expectNumber(fast.evaluate('=SUMPRODUCT(A1:A3, B1:B3)', store.resolver), 17);
    // Mismatched shapes follow Excel's rule: #VALUE!.
    assert.equal(fast.evaluate('=SUMPRODUCT(A1:A3, B1:B2)', store.resolver), '#VALUE!');
    // Sparse gap: C column absent entirely -> treated as empty.
    expectNumber(fast.evaluate('=COUNT(C1:C100)', store.resolver), 0);
});

test('rangeReader streams formula cells through cycle detection', () => {
    const cells = makeCells({
        '0:0': { value_type: 'formula', formula: 'A2*2' },
        '1:0': { value_type: 'number', value: 21 },
    });
    const store = createColumnStore(cells);
    const fast = createFormulaEngine({ disableCache: true, rangeReader: store.rangeReader });
    // A1 evaluates to A2*2 = 42; the range sum is 42 + 21 = 63.
    expectNumber(fast.evaluate('=SUM(A1:A2)', store.resolver), 63);
    // A1 -> A2 -> A1 cycle still detected through the bulk path.
    cells.set('1:0', { value_type: 'formula', formula: 'A1' });
    const store2 = createColumnStore(cells);
    const fast2 = createFormulaEngine({ disableCache: true, rangeReader: store2.rangeReader });
    assert.equal(fast2.evaluate('=SUM(A1:A2)', store2.resolver), '#CYCLE!');
});

test('tokenizer lexes a dotted function name', () => {
    // ERROR.TYPE is registered, but the lexer used to stop at the dot and throw,
    // so the function was unreachable.
    const tokens = tokenize('ERROR.TYPE(1/0)');
    assert.equal(tokens[0].type, 'function');
    assert.equal(tokens[0].value, 'ERROR.TYPE');
    // A decimal number is still a single number token.
    const decimal = tokenize('=A1+1.5');
    assert.equal(decimal[3].type, 'number');
    assert.equal(decimal[3].value, 1.5);
});

test('an error value from a cell propagates like a raised error', () => {
    // A referenced cell holding #DIV/0! is a value, not a thrown error, and it
    // has to travel the same way. The coercion helpers used to mangle it:
    // ABS reported #VALUE! and PROPER re-cased the error text.
    const cells = makeCells({
        '0:0': { value_type: 'formula', formula: '1/0' },
    });
    const r = resolverFrom(cells);
    const engine = createFormulaEngine();
    for (const formula of ['=ABS(A1)', '=ROUND(A1, 0)', '=PROPER(A1)', '=SUM(A1)',
        '=LEFT(A1, 1)', '=DATE(A1, 1, 1)']) {
        assert.equal(engine.evaluate(formula, r), '#DIV/0!', formula);
    }
    // COUNT/COUNTA classify it instead, and the IS* family inspects it.
    expectNumber(engine.evaluate('=COUNT(A1)', r), 0);
    expectNumber(engine.evaluate('=COUNTA(A1)', r), 1);
    assert.equal(engine.evaluate('=ISERROR(A1)', r), true);
    assert.equal(engine.evaluate('=ISNUMBER(A1)', r), false);
});

test('SUMPRODUCT propagates an error cell', () => {
    const cells = makeCells({
        '0:0': { value_type: 'number', value: 2 },
        '0:1': { value_type: 'formula', formula: '1/0' },
    });
    const engine = createFormulaEngine();
    assert.equal(
        engine.evaluate('=SUMPRODUCT(A1:A1, B1:B1)', resolverFrom(cells)),
        '#DIV/0!',
    );
});

test('SUMPRODUCT propagates an error past a non-numeric short-circuit', () => {
    const cells = makeCells({
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    // The empty text slot folds to zero, but it must not short-circuit past
    // the error cell in the next matrix: Excel and the server engine return
    // the error, where reaching the error only as the fold walked answered 0.
    assert.equal(engine.evaluate('=SUMPRODUCT("", A5)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=SUMPRODUCT("", A5, "")', r), '#DIV/0!');
});

test('the IS* family and TYPE inspect an error operand', () => {
    // These answer a question *about* the value, so an error is ordinary input
    // rather than something to propagate.
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=ISNUMBER(1/0)', r), false);
    assert.equal(engine.evaluate('=ISTEXT(1/0)', r), false);
    assert.equal(engine.evaluate('=ISBLANK(1/0)', r), false);
    assert.equal(engine.evaluate('=ISLOGICAL(1/0)', r), false);
    assert.equal(engine.evaluate('=ISNONTEXT(1/0)', r), true);
    assert.equal(engine.evaluate('=ISERROR(1/0)', r), true);
    assert.equal(engine.evaluate('=ISERROR(1)', r), false);
    assert.equal(engine.evaluate('=ISNA(NA())', r), true);
    assert.equal(engine.evaluate('=ISNA(1/0)', r), false);
    expectNumber(engine.evaluate('=ERROR.TYPE(1/0)', r), 2);
    // TYPE reports 16 for an error, and that has to be tested before the text
    // branch: an error value is a string, so the old order answered 2.
    expectNumber(engine.evaluate('=TYPE(1/0)', r), 16);
    expectNumber(engine.evaluate('=TYPE(1)', r), 1);
    expectNumber(engine.evaluate('=TYPE("a")', r), 2);
    expectNumber(engine.evaluate('=TYPE(TRUE)', r), 4);
});

test('text arguments are coerced but text read from a reference is not', () => {
    // Excel distinguishes a literal argument from a referenced value: SUM("2")
    // is 2 (the text translates into a number) while SUM(A1) is 0 when A1 holds
    // the text "2". Coercing referenced text made a column of text-formatted
    // numbers silently add up.
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=SUM("2")', r), 2);
    expectNumber(engine.evaluate('=AVERAGE("2")', r), 2);
    expectNumber(engine.evaluate('=MIN("2")', r), 2);
    expectNumber(engine.evaluate('=MAX("2")', r), 2);
    expectNumber(engine.evaluate('=PRODUCT("2")', r), 2);
    expectNumber(engine.evaluate('=COUNT("2")', r), 1);
    // A text argument has to read as a whole number, not merely a prefix --
    // and the same rule applies to the arithmetic operators and to a numeric
    // function, which used to take the readable prefix with parseFloat().
    expectNumber(engine.evaluate('=SUM("2abc")', r), 0);
    assert.equal(engine.evaluate('="2abc"+1', r), '#VALUE!');
    assert.equal(engine.evaluate('="1e"+1', r), '#VALUE!');
    assert.equal(engine.evaluate('=ABS("2abc")', r), '#VALUE!');

    const cells = makeCells({
        '0:0': { value_type: 'text', value: '7' },
        '1:0': { value_type: 'number', value: 5 },
    });
    const rr = resolverFrom(cells);
    // A one-cell range and a bare cell reference are both references.
    expectNumber(engine.evaluate('=SUM(A1:A2)', rr), 5);
    expectNumber(engine.evaluate('=SUM(A1:A1)', rr), 0);
    expectNumber(engine.evaluate('=SUM(A1)', rr), 0);
    expectNumber(engine.evaluate('=COUNT(A1:A2)', rr), 1);
    expectNumber(engine.evaluate('=COUNT(A1)', rr), 0);
    expectNumber(engine.evaluate('=PRODUCT(A1:A2)', rr), 5);
    // A range holding no numbers has nothing to average.
    assert.equal(engine.evaluate('=AVERAGE(A1:A1)', rr), '#DIV/0!');
});

test('PRODUCT of no numeric values is zero', () => {
    // The mathematical empty product is 1, but Excel returns 0 for PRODUCT()
    // and for a range that holds no numbers.
    const engine = createFormulaEngine();
    const r = () => null;
    expectNumber(engine.evaluate('=PRODUCT()', r), 0);
    expectNumber(engine.evaluate('=PRODUCT("x")', r), 0);
});

test('TEXT rounds half away from zero', () => {
    // Excel rounds to the requested precision with the same rule as ROUND.
    const engine = createFormulaEngine();
    const r = () => null;
    assert.equal(engine.evaluate('=TEXT(1234.5, "0")', r), '1235');
    assert.equal(engine.evaluate('=TEXT(2.5, "0")', r), '3');
    assert.equal(engine.evaluate('=TEXT(-0.5, "0")', r), '-1');
    assert.equal(engine.evaluate('=TEXT(-0.4, "0")', r), '0');
    assert.equal(engine.evaluate('=TEXT(-2.5, "0")', r), '-3');
});

// ── criteria semantics ───────────────────────────────────────────────────

test('criteria comparisons rank types instead of coercing to a number', () => {
    // Excel ranks every value (number < text < FALSE < TRUE) and compares
    // inside its rank, so a text criterion carrying an operator matches the
    // text cells while a numeric one ignores them. Coercing both sides with
    // toNumber() either threw #VALUE! or matched nothing.
    const cells = makeCells({
        '0:0': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'text', value: 'two' },
        '2:0': { value_type: 'text', value: 'three' },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "<>x")', r), 3);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "<>two")', r), 2);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "<two")', r), 2);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, ">one")', r), 2);
    // Text comparison is case-insensitive, as in Excel.
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "TWO")', r), 1);
    // Every number sorts below every text value, so a numeric criterion that
    // only excludes one number still matches all three text cells.
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "<>2")', r), 3);
    // ... and one that asks for a number above them matches none.
    expectNumber(engine.evaluate('=SUMIF(A1:A3, ">2")', r), 0);
});

test('criteria wildcards match text like Excel', () => {
    // `*`, `?` and `~` pattern-match text cells in criteria. A bare pattern
    // (COUNTIF(range, "tw*")) and the `=`/`<>` forms match text cells against
    // the pattern, case-insensitively; a number, a boolean or a blank never
    // matches a pattern, so "<>tw*" counts them. The relational operators
    // keep their literal comparison (">tw*" does not pattern-match), and `~`
    // escapes `*`, `?` and `~` to literals.
    const cells = makeCells({
        '0:0': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'text', value: 'two' },
        '2:0': { value_type: 'text', value: 'three' },
        '0:1': { value_type: 'number', value: 10 },
        '1:1': { value_type: 'number', value: 20 },
        '2:1': { value_type: 'number', value: 30 },
        '0:2': { value_type: 'number', value: 2 },
        '1:2': { value_type: 'boolean', value: true },
    });
    const engine = createFormulaEngine();
    const r = resolverFrom(cells);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "tw*")', r), 1);
    // Matching is case-insensitive, so "T*" also catches "three".
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "T*")', r), 2);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "t?o")', r), 1);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "*o*")', r), 2);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "=tw*")', r), 1);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "<>tw*")', r), 2);
    // A pattern only matches text: numbers, booleans and blanks never match,
    // so the negated form counts them.
    expectNumber(engine.evaluate('=COUNTIF(C1:C2, "*")', r), 0);
    expectNumber(engine.evaluate('=COUNTIF(C1:C2, "<>*")', r), 2);
    // "~" escapes a wildcard to a literal: no cell holds the text "tw*".
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "tw~*")', r), 0);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, "tw~?")', r), 0);
    // The relational operators compare literally and do not pattern-match.
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, ">tw*")', r), 1);
    // The multi-criteria forms share the same matcher.
    expectNumber(engine.evaluate('=SUMIF(A1:A3, "t*", B1:B3)', r), 50);
    expectNumber(engine.evaluate('=AVERAGEIF(A1:A3, "t*", B1:B3)', r), 25);
    expectNumber(engine.evaluate('=COUNTIFS(A1:A3, "t*", B1:B3, ">15")', r), 2);
    expectNumber(engine.evaluate('=SUMIFS(B1:B3, A1:A3, "t*")', r), 50);
});

test('a single cell is a 1x1 range to the criteria functions', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 5 },
        '0:1': { value_type: 'number', value: 50 },
    }));
    expectNumber(engine.evaluate('=COUNTIF(A1, ">=1")', r), 1);
    expectNumber(engine.evaluate('=COUNTIF(A1, ">9")', r), 0);
    expectNumber(engine.evaluate('=SUMIF(A1, ">=1", B1)', r), 50);
    expectNumber(engine.evaluate('=SUMIFS(B1, A1, ">=1")', r), 50);
    expectNumber(engine.evaluate('=COUNTIFS(A1, ">=1")', r), 1);
    expectNumber(engine.evaluate('=AVERAGEIFS(B1, A1, ">=1")', r), 50);
});

test('a criteria range shorter than the spine never matches', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 3 },
    }));
    // The criteria range is one scalar cell; positions past it have no entry,
    // so they cannot match. Reading `undefined` let the empty-string criteria
    // match them -- SUMIFS answered 5 where Excel and the server engine say 0.
    expectNumber(engine.evaluate('=SUMIFS(A1:A3, 0, "")', r), 0);
    expectNumber(engine.evaluate('=SUMIFS(A1:A3, 0, "=0")', r), 1);
    expectNumber(engine.evaluate('=SUMIFS(A1:A3, "", "")', r), 1);
    assert.equal(engine.evaluate('=AVERAGEIFS(A1:A3, 0, "")', r), '#DIV/0!');
    expectNumber(engine.evaluate('=AVERAGEIFS(A1:A3, "", "")', r), 1);
});

test('a scalar or criteria argument is read through its reference', () => {
    // A1=1, A2=2, A3=3, A5=#DIV/0!, A6="7", B1=10, B2=20, B3=30, B6=TRUE.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 3 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
        '5:0': { value_type: 'text', value: '7' },
        '0:1': { value_type: 'number', value: 10 },
        '1:1': { value_type: 'number', value: 20 },
        '2:1': { value_type: 'number', value: 30 },
        '5:1': { value_type: 'boolean', value: true },
    }));
    // The range functions take their arguments unevaluated, so a scalar or a
    // criterion written as a cell has to be read out of that cell.
    expectNumber(engine.evaluate('=LARGE(A1:A3, A1)', r), 3);
    expectNumber(engine.evaluate('=SMALL(A1:A3, A1)', r), 1);
    expectNumber(engine.evaluate('=LARGE(A1:A3, B6)', r), 3);
    expectNumber(engine.evaluate('=RANK(A1, A1:A3)', r), 3);
    expectNumber(engine.evaluate('=RANK(A1, A1:A3, A1)', r), 1);
    expectNumber(engine.evaluate('=PERCENTILE(A1:A3, A1)', r), 3);
    expectNumber(engine.evaluate('=QUARTILE(A1:A3, A1)', r), 1.5);
    expectNumber(engine.evaluate('=COUNTIF(A1:A3, A1)', r), 1);
    expectNumber(engine.evaluate('=SUMIF(A1:A3, A1, B1:B3)', r), 10);
    expectNumber(engine.evaluate('=SUMIFS(B1:B3, A1:A3, A1)', r), 10);
    expectNumber(engine.evaluate('=COUNTIFS(A1:A3, A1)', r), 1);
    // The cell's text coerces like a literal argument; its error propagates.
    assert.equal(engine.evaluate('=LARGE(A1:A3, A6)', r), '#NUM!');
    assert.equal(engine.evaluate('=LARGE(A1:A3, A5)', r), '#DIV/0!');
});

test('an error operand a branch reaches is the answer', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    assert.equal(engine.evaluate('=CHOOSE(A1, "a", "b")', r), '#DIV/0!');
    assert.equal(engine.evaluate('=SWITCH(A1, 1, "one", "other")', r), '#DIV/0!');
    assert.equal(engine.evaluate('=SWITCH(2, 1, "one", A1, "other")', r), '#DIV/0!');
    // Only the cases the scan reaches are evaluated.
    assert.equal(engine.evaluate('=SWITCH(1, 1, "x", A1, "other")', r), 'x');
});

test('PERCENTRANK bounds its significance', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 3 },
    }));
    assert.equal(engine.evaluate('=PERCENTRANK(A1:A3, 1, 0)', r), '#NUM!');
    assert.equal(engine.evaluate('=PERCENTRANK(A1:A3, 1, 0.5)', r), '#NUM!');
    expectNumber(engine.evaluate('=PERCENTRANK(A1:A3, 1, 1)', r), 0.2);
    // More digits than a double has cannot round anything: the value comes
    // back whole rather than dividing an infinity by itself.
    expectNumber(engine.evaluate('=PERCENTRANK(A1:A3, 1, 999)', r), 0.5 / 3);
});

test('COUNTBLANK propagates a returned error but not a referenced cell', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    // A referenced error cell is a value COUNTBLANK reads and counts as
    // non-blank; a written error, and one a nested call *returns*, propagate.
    assert.equal(engine.evaluate('=COUNTBLANK(A5)', r), 0);
    assert.equal(engine.evaluate('=COUNTBLANK(1/0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=COUNTBLANK(SUM(A5))', r), '#DIV/0!');
    assert.equal(engine.evaluate('=COUNTBLANK("")', r), 1);
});

test('a range operand in a binary operator is scalarized', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 3 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    // A range reference is kept an array until the operator applies it, so the
    // *other* operand's error is not masked by the range's own #VALUE!.
    assert.equal(engine.evaluate('=A1:A3+A5', r), '#DIV/0!');
    assert.equal(engine.evaluate('=A1:A3-A5', r), '#DIV/0!');
    // The operator then scalarizes the array: two matrices are never compared
    // by reference (that used to answer a bare FALSE/TRUE), and a matrix where
    // one value belongs is #VALUE!.
    assert.equal(engine.evaluate('=A1:A3=A1:A3', r), '#VALUE!');
    assert.equal(engine.evaluate('=A1:A3=1', r), '#VALUE!');
    assert.equal(engine.evaluate('=A1:A3&1', r), '#VALUE!');
});

test('a long-lived engine resets its dependency budget per formula', () => {
    // The budget bounds one formula's dependency graph. It used to accumulate
    // across every formula the engine evaluated, so once MAX_DEPENDENCIES was
    // reached every later formula -- even SUM(1) -- answered #NUM!. A small cap
    // keeps the regression fast.
    const engine = createFormulaEngine({ maxDependencies: 50, disableCache: true });
    for (let i = 0; i < 40; i += 1) engine.evaluate(`DEVSQ(SUM(${i}))`, () => null);
    assert.equal(engine.evaluate('SUM(1)', () => null), 1);
    assert.equal(engine.evaluate('DEVSQ(SUM(1))', () => null), 0);

    // A genuinely runaway cycle is still caught.
    const cyclic = { value_type: 'formula', value: null, formula: 'A1' };
    const cyclicResolver = (sheet, row, col) => (row === 0 && col === 0 ? cyclic : null);
    assert.equal(engine.evaluate('A1', cyclicResolver), '#CYCLE!');
});

test('a binary operator answers the left error before the right operand runs', () => {
    // An error *cell* reads as an error value, but a function body that fails
    // *throws* (NA()) and only becomes a value at the top level. Evaluating the
    // right operand eagerly let that throw unwind before the left error was
    // inspected, so `A5+NA()` answered #N/A where Excel and the server engine
    // answer A5's #DIV/0!.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    assert.equal(engine.evaluate('=A5+NA()', r), '#DIV/0!');
    assert.equal(engine.evaluate('=A5&NA()', r), '#DIV/0!');
    assert.equal(engine.evaluate('=A5+ABS("x")', r), '#DIV/0!');
    // The mirror image still answers the left operand's error.
    assert.equal(engine.evaluate('=NA()+A5', r), '#N/A');
});

test('MATCH reads its exact-match key as one scalar slot', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '1:0': { value_type: 'number', value: 2 },
        '2:0': { value_type: 'number', value: 3 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    // lookupEquals scalarizes the key (via toNumber/toText): an error cell in a
    // multi-cell key propagates and a multi-cell key with no error is #VALUE!.
    assert.equal(engine.evaluate('=MATCH(A1:A5,A1:A5,0)', r), '#DIV/0!');
    assert.equal(engine.evaluate('=MATCH(A1:A2,A1:A5,0)', r), '#VALUE!');
    // The approximate branches rank the key instead of coercing it.
    assert.equal(engine.evaluate('=MATCH(A1:A5,"x")', r), '#N/A');
});

test('concatenation sits between arithmetic and comparison', () => {
    // Excel's precedence: `&` binds looser than arithmetic and tighter than
    // the comparison operators. Putting it below comparison made `1=1&1`
    // answer the text "TRUE1" instead of FALSE.
    const engine = createFormulaEngine();
    const none = () => null;
    assert.equal(engine.evaluate('=1&1+1', none), '12');
    assert.equal(engine.evaluate('=1&2*3', none), '16');
    assert.equal(engine.evaluate('=1=1&1', none), false);
    assert.equal(engine.evaluate('=1&1=1', none), false);
    assert.equal(engine.evaluate('=1<2&3', none), true);
});

test('a unary coercion failure is an error value an error-catcher sees', () => {
    const engine = createFormulaEngine();
    const none = () => null;
    assert.equal(engine.evaluate('=-"abc"', none), '#VALUE!');
    assert.equal(engine.evaluate('=IFERROR(-"abc",9)', none), 9);
    assert.equal(engine.evaluate('=IFERROR("abc"%,9)', none), 9);
});

test('a colon the tokenizer did not fold into a range is not a range', () => {
    // The server engine has no colon operator: it folds "A1:B2" into a single
    // reference token and rejects any other colon, so `1:1` (a whole-row
    // reference), `A:A`, a spaced `A1 : B2` and a computed endpoint are all
    // #VALUE!. Building a range from any colon and defaulting a non-reference
    // endpoint to A1 made `1:1` read as A1:A1 and `OFFSET(A1,0,0):B2`
    // collapse to A1:B2.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'text', value: 'two' },
    }));
    for (const formula of ['=1:1', '=A:A', '=A1 : B2', '=OFFSET(A1,0,0):B2']) {
        assert.equal(engine.evaluate(formula, r), '#VALUE!', formula);
    }
    // A folded range still works, in either direction.
    assert.deepEqual(engine.evaluate('=A1:B2', r), [[1, 'one'], [2, 'two']]);
    assert.deepEqual(engine.evaluate('=B2:A1', r), [[1, 'one'], [2, 'two']]);
});

test('an absolute reference may start with a dollar sign', () => {
    // The cellRef pattern was only tried after an identifier match, so a
    // leading '$' fell through to "Unexpected character" and both $A1 and
    // $A$1 were #VALUE! while A$1 worked.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'text', value: 'two' },
    }));
    assert.equal(engine.evaluate('=$A$1', r), 1);
    assert.equal(engine.evaluate('=$A1', r), 1);
    assert.equal(engine.evaluate('=SUM($A$1:$B$2)', r), 3);
});

test('a lookup index and match type truncate toward zero', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'text', value: 'two' },
    }));
    // int() on the server: a fractional match type lands on 0, 1 or -1, and a
    // fractional index selects its truncated column instead of running past
    // the last one.
    assert.equal(engine.evaluate('=MATCH(1,1,0.5)', r), 1);
    assert.equal(engine.evaluate('=VLOOKUP(1,A1:B2,1.9)', r), 1);
    // The column index is checked against the table width before the search,
    // so a miss with a bad index is #REF!, not #N/A.
    assert.equal(engine.evaluate('=VLOOKUP(-1,0.5,2)', r), '#REF!');

    const withError = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    // ... but the lookup value slot is read before that check, so its error
    // cell propagates first.
    assert.equal(engine.evaluate('=VLOOKUP(A1:A5,A1:A5,2)', withError), '#DIV/0!');
    // The exact comparison scalarizes the lookup value: a boolean key against
    // a multi-cell value is #VALUE!, not a plain miss.
    assert.equal(engine.evaluate('=MATCH(A1:A3,FALSE,0)', withError), '#VALUE!');
});

test('OFFSET truncates a fractional offset toward zero', () => {
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '0:1': { value_type: 'text', value: 'one' },
        '1:0': { value_type: 'number', value: 2 },
        '1:1': { value_type: 'text', value: 'two' },
    }));
    // A raw 0.5 offset read a fractional coordinate no cell sat at; the server
    // truncates with int(), so these read the anchor cell.
    assert.equal(engine.evaluate('=OFFSET(A2,0.5,0)', r), 2);
    assert.equal(engine.evaluate('=OFFSET(A2,0.5,A1)', r), 'two');
});

test('a unary plus is the identity at parse time', () => {
    // Dropping the node -- the server reduces `+` to its operand -- keeps a
    // shape-sensitive function reading a reference argument as a reference:
    // SUMIF(+(A5), 1) is 0 (the error cell simply does not match) and
    // OFFSET(+(A1), 0, 0) is A1, where a kept node made both a computed value.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({
        '0:0': { value_type: 'number', value: 1 },
        '4:0': { value_type: 'formula', formula: '1/0', value: null },
    }));
    assert.equal(engine.evaluate('=SUMIF(+(A5),1)', r), 0);
    assert.equal(engine.evaluate('=OFFSET(+(A1),0,0)', r), 1);
    assert.equal(engine.evaluate('=+"2"', r), '2');
    assert.equal(engine.evaluate('=+-1', r), -1);
});

test('XLOOKUP reads its lookup array before its return array', () => {
    // The lookup array's error must be answered before the return array is
    // evaluated: with both read first, a return array that *raises* (LCM's
    // #NUM!) unwound past the lookup array's error. The server reads the two
    // blocks in order and returns the first error.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({}));
    assert.equal(engine.evaluate('=XLOOKUP(0,1/0,LCM(-1,1))', r), '#DIV/0!');
    assert.equal(engine.evaluate('=XLOOKUP(0,1/0,NA())', r), '#DIV/0!');
    assert.equal(engine.evaluate('=XLOOKUP(0,1,NA())', r), '#N/A');
    assert.equal(engine.evaluate('=XLOOKUP(0,NA(),1/0)', r), '#N/A');
});

test('the time readers round a serial to 15 significant digits', () => {
    // Excel keeps only 15 significant decimal digits, so a serial a hair below
    // a second rounds up before the time is read (0.9999999999999999 is 1),
    // while a serial carrying more than 15 digits rounds down first
    // (28/3 is 9.33333333333333, i.e. 07:59:59). Reading through a Date built
    // on the Excel epoch let its ~2e12 ms width round the leftover fraction up
    // instead, so the two engines disagreed in both directions at a boundary.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({}));
    assert.equal(engine.evaluate('=HOUR(28/3)', r), 7);
    assert.equal(engine.evaluate('=MINUTE(28/3)', r), 59);
    assert.equal(engine.evaluate('=SECOND(28/3)', r), 59);
    assert.equal(engine.evaluate('=HOUR(9.333333333333332)', r), 7);
    assert.equal(engine.evaluate('=MINUTE(9.333333333333332)', r), 59);
    assert.equal(engine.evaluate('=SECOND(9.333333333333332)', r), 59);
    assert.equal(engine.evaluate('=HOUR(0.9999999999999999)', r), 0);
    assert.equal(engine.evaluate('=MINUTE(0.9999999999999999)', r), 0);
    assert.equal(engine.evaluate('=SECOND(0.9999999999999999)', r), 0);
    // The whole-second truncation the table already pins is unchanged.
    assert.equal(engine.evaluate('=SECOND(0.04701185841617224)', r), 41);
});

test('the date readers round a serial to 15 significant digits', () => {
    // The same 15-digit storage rule the time readers follow decides a date
    // part, because Excel stores the serial before either reads it. A serial a
    // hair below a day boundary is stored as the boundary: 45291.99999999999
    // rounds to 45292 and names 2024-01-01, so every date part answers the
    // boundary's, not the raw fraction's.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({}));
    assert.equal(engine.evaluate('=YEAR(45291.99999999999)', r), 2024);
    assert.equal(engine.evaluate('=MONTH(45291.99999999999)', r), 1);
    assert.equal(engine.evaluate('=DAY(45291.99999999999)', r), 1);
    assert.equal(engine.evaluate('=WEEKDAY(45291.99999999999)', r), 2);
    // The rule is symmetric about zero: -0.9999999999999999 stores as -1.
    assert.equal(engine.evaluate('=YEAR(-0.9999999999999999)', r), 1899);
    assert.equal(engine.evaluate('=MONTH(-0.9999999999999999)', r), 12);
    assert.equal(engine.evaluate('=DAY(-0.9999999999999999)', r), 29);
    assert.equal(engine.evaluate('=WEEKDAY(-0.9999999999999999)', r), 6);
    // DAYS, EDATE, EOMONTH, WORKDAY and NETWORKDAYS read a serial they round
    // the same way, so each stays on the day the stored value names.
    assert.equal(engine.evaluate('=DAYS(10.9, 0.1)', r), 10);
    assert.equal(engine.evaluate('=DAYS(0.9, 0.1)', r), 0);
    assert.equal(engine.evaluate('=DAYS(45291.99999999999, 45292)', r), 0);
    assert.equal(engine.evaluate('=EDATE(45291.99999999999, 1)', r), 45323);
    assert.equal(engine.evaluate('=EOMONTH(45291.99999999999, 1)', r), 45351);
    assert.equal(engine.evaluate('=WORKDAY(45291.99999999999, 1)', r), 45293);
    assert.equal(engine.evaluate('=NETWORKDAYS(45291.99999999999, 45292)', r), 1);
    // The date range is checked on the rounded part, not the raw serial: a
    // serial in range whose fraction is a time of day still names 9999-12-31,
    // while one that stores outside the span is #NUM!.
    assert.equal(engine.evaluate('=YEAR(2958465.5)', r), 9999);
    assert.equal(engine.evaluate('=YEAR(2958465.999999999)', r), '#NUM!');
    // A holiday names the day its rounded serial's integer part (truncated
    // toward zero): 45291.99999999999 counts as 45292, and -2.5 as -2.
    assert.equal(engine.evaluate('=NETWORKDAYS(45292, 45292, 45291.99999999999)', r), 0);
    assert.equal(engine.evaluate('=NETWORKDAYS(-2, -2, -2.5)', r), 0);
    assert.equal(engine.evaluate('=WORKDAY(-3, 1, -2.5)', r), -1);
    // A reversed span counts negative, as Excel does: the same workdays are
    // counted forward, then negated, so a holiday counts either way.
    assert.equal(engine.evaluate('=NETWORKDAYS(DATE(2024,1,10),DATE(2024,1,1))', r), -8);
    assert.equal(engine.evaluate('=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,10),DATE(2024,1,2))', r), 7);
    assert.equal(engine.evaluate('=NETWORKDAYS(DATE(2024,1,10),DATE(2024,1,1),DATE(2024,1,2))', r), -7);
});

test('the spread measures sum the way the server does', () => {
    // A plain left-to-right sum lands a unit in the last place away from the
    // server's compensated sum, which only shows once the value is spelled as
    // text: VAR(1e3, 12, 1, 2, 3) is 198223.30000000002 with the naive loop and
    // 198223.3 on the server.
    const engine = createFormulaEngine();
    const r = resolverFrom(makeCells({}));
    assert.equal(engine.evaluate('=VAR(1e3,12,1,2,3)&""', r), '198223.3');
    assert.equal(engine.evaluate('=VAR(1e3,12,1)&""', r), '329044.33333333326');
    assert.equal(engine.evaluate('=VAR(2,4,6)', r), 4);
    assert.equal(engine.evaluate('=STDEV(2,4,6)', r), 2);
    assert.equal(engine.evaluate('=DEVSQ(1,2,3)', r), 2);
    assert.equal(engine.evaluate('=AVEDEV(1,2,3,4)', r), 1);
});

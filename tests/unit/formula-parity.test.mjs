/**
 * Cross-engine formula semantics, driven by the shared case table.
 *
 * tests/unit/data/formula-parity-cases.json is the contract the PlexiSum client
 * engine and the PlexiSum server engine are both held to. The identical file is
 * committed to both repositories, and every expected value in it is what Excel
 * returns -- except for the divergences listed in the formula-engine README,
 * where the expectation is the value both engines agree on.
 *
 * Because each engine asserts against the same table, a change to one engine's
 * semantics that the other does not share fails here rather than drifting
 * silently until someone notices a different answer on screen.
 *
 * Run with: node --test tests/unit/formula-parity.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

const TABLE_URL = new URL('./data/formula-parity-cases.json', import.meta.url);
const TABLE_BYTES = readFileSync(TABLE_URL);
const TABLE = JSON.parse(TABLE_BYTES);

// The two repositories each commit a copy of this file, and each engine tests
// itself against the copy it ships. Pinning the digest turns "the copies must
// stay byte-identical" from a comment into a test: edit either copy without
// mirroring it and the digest below stops matching, which fails *here* rather
// than leaving the two engines silently asserting different contracts.
const TABLE_SHA256 = '346a7e3ad5e146b7dda16cfe615b3582494cd72b151b9929071e9f616571d377';

test('case table matches the shared digest', () => {
    const digest = createHash('sha256').update(TABLE_BYTES).digest('hex');
    assert.equal(
        digest,
        TABLE_SHA256,
        'formula-parity-cases.json changed. Copy it byte-for-byte to '
        + 'plexichat/src/tests/suite/formula_parity_cases.json and update '
        + 'TABLE_SHA256 in both parity tests to ' + digest,
    );
});

/**
 * Turn "A5" into a 0-based {row, col}.
 * @param {string} ref - An A1-style cell reference.
 */
function parseRef(ref) {
    const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
    const digits = ref.replace(/[^0-9]/g, '');
    let column = 0;
    for (const char of letters) {
        column = column * 26 + (char.charCodeAt(0) - 64);
    }
    return { row: Number(digits) - 1, col: column - 1 };
}

const CELLS = new Map();
for (const [ref, entry] of Object.entries(TABLE.grid)) {
    const { row, col } = parseRef(ref);
    const cell = entry && typeof entry === 'object'
        ? { value_type: 'formula', value: null, formula: entry.formula }
        : { value_type: typeof entry, value: entry, formula: null };
    CELLS.set(`${row},${col}`, cell);
}

function resolver(sheet, row, col) {
    return CELLS.get(`${row},${col}`) ?? null;
}

/**
 * Decode a typed expectation such as "number:6" or "error:#DIV/0!".
 * @param {string} raw - The expectation string from the table.
 */
function parseExpected(raw) {
    const index = raw.indexOf(':');
    const kind = raw.slice(0, index);
    const literal = raw.slice(index + 1);
    switch (kind) {
        case 'number': return Number(literal);
        case 'text': return literal;
        case 'boolean': return literal === 'true';
        case 'error': return literal;
        case 'blank': return null;
        default: throw new Error(`unknown expectation ${raw}`);
    }
}

for (const { formula, expected } of TABLE.cases) {
    test(`shared case table: ${formula}`, () => {
        const engine = createFormulaEngine();
        const actual = engine.evaluate(formula, resolver);
        const want = parseExpected(expected);
        if (typeof want === 'number') {
            // A few cases are irrational (PI, RADIANS); the table stores them
            // rounded, so compare with a tolerance and require a real number.
            assert.equal(typeof actual, 'number', `${formula} -> ${actual}`);
            assert.ok(
                Math.abs(actual - want) < 1e-9,
                `${formula} -> ${actual}, expected ${want}`,
            );
            return;
        }
        assert.deepEqual(actual, want, `${formula} -> ${actual}, expected ${want}`);
    });
}

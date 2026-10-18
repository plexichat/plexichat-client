/**
 * The numeric extremes that used to hang or throw, pinned to their answers.
 *
 * A formula is untrusted input. The depreciation period, the binomial success
 * count and the Poisson event count are unrestricted doubles, and the original
 * implementations walked a loop once per unit of them: `DB(1000,100,10,1e9)`,
 * `BINOMDIST(1e9,1e9,0.5,TRUE)` and `POISSON(1e9,1,TRUE)` ran for hours. The
 * inverse distributions were worse -- `BETAINV` converged on whatever the
 * overflowing incomplete-beta factor left behind rather than reporting it.
 *
 * Each loop is bounded now by `MAX_LOOP_ITERATIONS` and the cumulative sums
 * walk their own term product instead of rebuilding it, so every call below
 * returns promptly. The server repository pins the same arguments to the same
 * answers (`test_sum_extreme_arguments.py`), and its cross-engine matrix runs
 * them through both engines; this is the checkout-local half, with a per-test
 * timeout so a regression to an unbounded loop fails instead of hanging the
 * runner.
 *
 * Run with: node --test tests/unit/formula-extremes.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

// A finite answer is a number to compare with the tolerance the fuzz uses; the
// rest are the exact error string.
const CASES = [
    // A period whose depreciation underflows keeps the zero the loop settled
    // on instead of counting out the remaining periods.
    ['DB(1000,100,10,1000000000)', 0],
    ['DB(1000,100,10,1e18)', 0],
    // A period past the iteration bound is #NUM! rather than a hang.
    ['DB(1000,100,1000000000,1000000000)', '#NUM!'],
    ['DB(1000,1001,10,1e9)', '#NUM!'],
    // ...but a period at the bound still computes.
    ['DB(1000,100,1000000000,100000)', 2.302054999082164e-06],
    ['DB(1000,100,1000000000,5)', 2.302585101363495e-06],
    // The cumulative distributions cap their summed terms.
    ['BINOMDIST(1000000000,1000000000,0.5,TRUE)', '#NUM!'],
    ['BINOMDIST(170,1e18,0.5,TRUE)', '#NUM!'],
    ['BINOMDIST(100000,100000,0.5,TRUE)', '#NUM!'],
    ['POISSON(1000000000,1,TRUE)', '#NUM!'],
    ['POISSON(1,1000000000,TRUE)', 0],
    ['POISSON(100000,1,TRUE)', 1],
    // The inverse distributions answer #NUM! where a factor overflows instead
    // of converging on whatever the overflow left behind.
    ['GAMMAINV(0.5,1e18,1e18)', 9.999999999708962e+35],
    ['GAMMAINV(0.5,1e300,1e300)', '#NUM!'],
    ['BETAINV(0.5,1e300,1e300)', '#NUM!'],
    ['BETAINV(0.5,1e18,1e18)', 0.49999999999954525],
    // The counting functions stop at the double overflow rather than looping.
    ['FACTDOUBLE(1000000000)', '#NUM!'],
    ['FACT(1000000000)', '#NUM!'],
    ['COMBIN(1000000000,500000000)', '#NUM!'],
    ['PERMUT(1000000000,500000000)', '#NUM!'],
    ['MULTINOMIAL(1000000000,1000000000)', '#NUM!'],
    ['COMBINA(1000000000,1000000000)', '#NUM!'],
];

test('extreme arguments match the pinned answer', { timeout: 30000 }, () => {
    const engine = createFormulaEngine();
    const resolve = () => null;
    for (const [formula, expected] of CASES) {
        const result = engine.evaluate(formula, resolve);
        if (typeof expected === 'number') {
            assert.equal(typeof result, 'number', `${formula} -> ${JSON.stringify(result)}`);
            assert.ok(
                Math.abs(result - expected) <= 1e-9,
                `${formula} -> ${result}, expected ${expected}`,
            );
        } else {
            assert.equal(result, expected, `${formula} -> ${JSON.stringify(result)}`);
        }
    }
});

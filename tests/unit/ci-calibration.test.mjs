/**
 * The slow-test gate's calibration workload.
 *
 * ``scripts/check-slow-tests.cjs`` holds every test to a wall-clock ceiling, and
 * a wall clock measures the machine as much as the code: on a busy runner the
 * heaviest unit tests were measured at 1.9s - 1.2s while every core was idle and
 * at 6.8s - 7.9s while the box was oversubscribed, so a fixed ceiling reds the
 * pipeline for a slow machine rather than a slow test.
 *
 * This test therefore does a *fixed* amount of CPU work -- the same loop, the
 * same iteration count, on every run -- so its own duration in the JUnit report
 * is a measurement of the machine the suite just ran on. The gate divides that
 * measurement by the reference below and scales its ceiling by the result, which
 * leaves a regression detectable (a test twice as slow as it was still crosses a
 * nominal ceiling) while a contended box no longer does.
 *
 * The work is deliberately arithmetic: no I/O, no allocation, no randomness, and
 * a pinned checksum, so neither dead-code elimination nor a data-dependent
 * branch can change the iteration count being timed.
 *
 * Run with: node --test tests/unit/ci-calibration.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Fixed work units. Changing this changes what the reference time means, so
 * ``CALIBRATION_REFERENCE_SECONDS`` in scripts/check-slow-tests.cjs has to be
 * re-measured with it: the count is quoted in that constant's comment.
 */
export const CALIBRATION_ITERATIONS = 80_000_000;

/** The checksum the loop must produce, so the test cannot pass vacuously. */
const EXPECTED_CHECKSUM = 997_834;

/**
 * Pure integer arithmetic, ~0.3s of CPU on the reference box at the count above.
 * @param {number} iterations
 * @returns {number} The accumulating checksum.
 */
export function calibrationWork(iterations) {
    let acc = 0;
    for (let i = 1; i <= iterations; i += 1) {
        acc = (acc + (i % 7) * 3) % 1_000_003;
    }
    return acc;
}

test('measures this machine so the slow-test gate can tell a slow box from a slow test', (t) => {
    const started = process.hrtime.bigint();
    const checksum = calibrationWork(CALIBRATION_ITERATIONS);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;

    assert.equal(
        checksum,
        EXPECTED_CHECKSUM,
        'the calibration workload did not do the work it claims to; the gate '
            + 'would be scaling its ceiling by a measurement of something else',
    );
    t.diagnostic(
        `calibration: ${CALIBRATION_ITERATIONS.toLocaleString()} units in ${ms.toFixed(1)}ms `
            + '(the slow-test gate scales its ceiling by this against the pinned reference)',
    );
});

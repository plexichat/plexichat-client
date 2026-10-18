/**
 * The slow-test gate's calibration workload for the e2e job.
 *
 * ``scripts/check-slow-tests.cjs`` holds every test to a wall-clock ceiling, and
 * a wall clock measures the machine as much as the code. The unit suite carries
 * its own calibration (``tests/unit/ci-calibration.test.mjs``), but that number
 * describes the box *when the unit job ran* -- and the e2e job is a different
 * job, minutes later, often on the same runner as another project's pipeline.
 * ``offline-merge.spec.cjs``'s cold-open test is 5.7s on an idle box and was
 * measured at 22.7s under that contention, which a ceiling scaled by a factor
 * measured elsewhere could not tell apart from a regression.
 *
 * This test therefore does the same *fixed* amount of work -- the same loop, the
 * same iteration count, in the browser the e2e suite actually drives -- so its
 * own duration in the e2e JUnit report measures the machine *this* job ran on.
 * The gate scales the e2e ceiling by that measurement alone.
 *
 * The work is deliberately arithmetic: no I/O, no allocation, no randomness, and
 * a pinned checksum, so neither dead-code elimination nor a data-dependent
 * branch can change the iteration count being timed.
 *
 * Run with: npx playwright test tests/e2e/ci-calibration.spec.cjs
 */
'use strict';

const { test, expect } = require('@playwright/test');

/**
 * Fixed work units. Raising this changes what the reference time means, so
 * ``E2E_CALIBRATION_REFERENCE_SECONDS`` in ci-tooling has to be re-measured with
 * it.
 */
const CALIBRATION_ITERATIONS = 10_000_000;

/** The checksum the loop must produce, so the test cannot pass vacuously. */
const EXPECTED_CHECKSUM = 999_724;

test('measures this browser machine so the slow-test gate can tell a slow box from a slow test', async ({ page }) => {
    await page.goto('about:blank');
    const measured = await page.evaluate((iterations) => {
        let acc = 0;
        const started = performance.now();
        for (let i = 1; i <= iterations; i += 1) {
            acc = (acc + (i % 7) * 3) % 1_000_003;
        }
        return { acc, ms: performance.now() - started };
    }, CALIBRATION_ITERATIONS);

    expect(
        measured.acc,
        'the calibration workload did not do the work it claims to; the gate '
            + 'would be scaling its ceiling by a measurement of something else',
    ).toBe(EXPECTED_CHECKSUM);
    test.info().annotations.push({
        type: 'calibration',
        description: `${CALIBRATION_ITERATIONS} units in ${measured.ms.toFixed(1)}ms`,
    });
});

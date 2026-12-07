// Scalar regression for the NORMINV Acklam-coefficient hoist (PlexiSum
// statistical distributions). NORMINV runs once per rendered cell -- and
// NORMSINV / NORMINVS delegate to it -- so the old body rebuilt four literal
// coefficient arrays (21 numbers) on every call. They now live in one lazily
// built frozen table. Pure/cache assertions only -- no DOM, no deep diffs.
import test from "node:test";
import assert from "node:assert/strict";
import {
    DistributionFunctions,
    clearNormInvCoeffs,
    normInvCoeffStats,
    getNormInvCoeffs,
} from "../../src/js/suite/apps/plexisum/formula-engine/functions/statistical/distributions.js";

const { NORMINV, NORMSINV, NORMINVS } = DistributionFunctions;

test("NORMINV builds the coefficient tables once across many calls", () => {
    clearNormInvCoeffs();
    assert.equal(normInvCoeffStats.builds, 0, "tables start unbuilt after reset");

    const first = getNormInvCoeffs();
    assert.equal(normInvCoeffStats.builds, 1, "first access builds the tables once");
    assert.ok(Object.isFrozen(first), "shared holder is immutable");
    assert.ok(Object.isFrozen(first.a) && Object.isFrozen(first.b)
        && Object.isFrozen(first.c) && Object.isFrozen(first.d),
        "all four coefficient arrays are immutable");
    assert.equal(first.a.length + first.b.length + first.c.length + first.d.length, 21,
        "every Acklam coefficient is present");

    for (let i = 0; i < 2000; i += 1) {
        const p = 0.01 + (i % 98) / 100;
        NORMINV([p, i % 7, 1 + (i % 3)]);
        NORMSINV([p]);
        NORMINVS([p]);
    }
    assert.equal(normInvCoeffStats.builds, 1,
        "6000 cell evaluations must not rebuild the coefficient tables");
    assert.equal(Object.is(getNormInvCoeffs(), first), true,
        "the exact same table object is reused");
});

test("hoisted tables keep NORMINV numerically identical", () => {
    clearNormInvCoeffs();
    assert.ok(Math.abs(NORMINV([0.5, 0, 1])) < 1e-12, "NORMINV(0.5,0,1) === 0");
    assert.ok(Math.abs(NORMINV([0.908789, 40, 1.5]) - 42.000002008415805) < 1e-9,
        "central-region coefficient branch unchanged");
    assert.ok(Math.abs(NORMSINV([0.024]) - (-1.9773684300753998)) < 1e-9,
        "lower-tail coefficient branch unchanged");
    assert.ok(Math.abs(NORMSINV([0.99]) - 2.3263478743880235) < 1e-9,
        "upper-tail coefficient branch unchanged");
    assert.equal(normInvCoeffStats.builds, 1,
        "a mixed batch of arguments still builds only one coefficient table");
});

// Scalar regression for the gammaln() Lanczos-coefficient hoist (PlexiSum
// statistical helpers). gammaln runs once per rendered cell -- and several
// times per GAMMADIST/GAMMAINV/BETADIST/BETAINV cell via regGammaP/betai.
// Its six-string coefficient table used to be re-parsed with `.map(Number)`
// (fresh array + closure + six parses) on every call; it is now a single
// lazily built immutable table. Pure/cache assertions only -- no DOM,
// no deep diffs.
import test from "node:test";
import assert from "node:assert/strict";
import {
    gammaln,
    clearGammalnCof,
    gammalnCofStats,
    getGammalnCof,
} from "../../src/js/suite/apps/plexisum/formula-engine/functions/statistical/helpers.js";

test("gammaln parses the coefficient table once across many calls", () => {
    clearGammalnCof();
    assert.equal(gammalnCofStats.builds, 0, "table starts unbuilt after reset");

    const first = getGammalnCof();
    assert.equal(gammalnCofStats.builds, 1, "first access parses the table once");
    assert.ok(Object.isFrozen(first), "shared table is immutable");
    assert.equal(first.length, 6, "all six coefficients are present");

    for (let i = 0; i < 2000; i += 1) gammaln(1 + (i % 50));
    assert.equal(gammalnCofStats.builds, 1,
        "2000 gammaln cell evaluations must not rebuild/re-parse the table");
    assert.equal(Object.is(getGammalnCof(), first), true,
        "the exact same table object is reused");
});

test("hoisted table keeps gammaln numerically identical", () => {
    clearGammalnCof();
    assert.ok(Math.abs(gammaln(1) - 0) < 1e-12, "gammaln(1) === 0");
    assert.ok(Math.abs(gammaln(2) - 0) < 1e-12, "gammaln(2) === 0");
    assert.ok(Math.abs(gammaln(0.5) - Math.log(Math.sqrt(Math.PI))) < 1e-12,
        "gammaln(1/2) === ln(sqrt(pi))");
    assert.ok(Math.abs(gammaln(5) - Math.log(24)) < 1e-10, "gammaln(5) === ln(24)");
    assert.ok(Math.abs(gammaln(10) - Math.log(362880)) < 1e-9, "gammaln(10) === ln(9!)");
    assert.equal(gammalnCofStats.builds, 1,
        "a mixed batch of arguments still parses only one coefficient table");
});

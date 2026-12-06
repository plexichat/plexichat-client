// Scalar regression for the PlexiSum ERROR.TYPE lookup-table hoist.
// ERROR.TYPE() is evaluated once per rendered cell that uses the function;
// its old body rebuilt an eight-entry lookup object on every call. It is now
// one lazily built frozen table. Build counts, identity, immutability and
// error codes only -- no DOM, no deep diffs.
import test from "node:test";
import assert from "node:assert/strict";
import { createFormulaEngine } from "../../src/js/suite/apps/plexisum/formula-engine/index.js";
import {
    clearErrorTypeMap,
    errorTypeMapStats,
    getErrorTypeMap,
} from "../../src/js/suite/apps/plexisum/formula-engine/functions/information.js";

const engine = createFormulaEngine();
const resolve = () => null;
const errors = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#CYCLE!"];
const codes = [1, 2, 3, 4, 5, 6, 7, 8];

test("ERROR.TYPE lookup table is built once across many cell evaluations", () => {
    clearErrorTypeMap();
    assert.equal(errorTypeMapStats.builds, 0, "table starts unbuilt after reset");
    const first = getErrorTypeMap();
    assert.equal(errorTypeMapStats.builds, 1, "first access builds the table once");
    assert.ok(Object.isFrozen(first), "shared lookup table is immutable");
    assert.equal(Object.keys(first).length, 8, "every error code has an entry");
    for (let i = 0; i < errors.length; i += 1) {
        assert.equal(first[errors[i]], codes[i], `${errors[i]} maps to ${codes[i]}`);
    }

    // Force real re-evaluation (clear the engine result memo) and vary the
    // formula text so the cell-result cache cannot hide the calls.
    for (let i = 0; i < 2000; i += 1) {
        if (i % 8 === 0) engine.cache.clear();
        engine.evaluate(`ERROR.TYPE("${errors[i % errors.length]}")`, resolve);
    }
    assert.equal(errorTypeMapStats.builds, 1,
        "2000 per-cell ERROR.TYPE evaluations must not rebuild the lookup table");
    assert.equal(Object.is(getErrorTypeMap(), first), true,
        "the exact same frozen table object is reused");
});

test("hoisted lookup table keeps ERROR.TYPE semantics unchanged", () => {
    clearErrorTypeMap();
    const e2 = createFormulaEngine();
    assert.equal(e2.evaluate('ERROR.TYPE("#NULL!")', resolve), 1);
    assert.equal(e2.evaluate('ERROR.TYPE("#DIV/0!")', resolve), 2);
    assert.equal(e2.evaluate('ERROR.TYPE("#NUM!")', resolve), 6);
    assert.equal(e2.evaluate('ERROR.TYPE("#N/A")', resolve), 7);
    assert.equal(e2.evaluate('ERROR.TYPE("#CYCLE!")', resolve), 8);
    assert.equal(e2.evaluate('ERROR.TYPE(42)', resolve), "#N/A", "non-error -> #N/A");
    assert.equal(e2.evaluate('ERROR.TYPE("abc")', resolve), "#N/A");
    assert.equal(errorTypeMapStats.builds, 1, "a mixed batch still builds only one table");

    clearErrorTypeMap();
    assert.equal(errorTypeMapStats.builds, 0);
    const e3 = createFormulaEngine();
    assert.equal(e3.evaluate('ERROR.TYPE("#REF!")', resolve), 4);
    assert.equal(errorTypeMapStats.builds, 1, "cleared table rebuilds exactly once");
});

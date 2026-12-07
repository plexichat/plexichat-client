// Scalar regression for the CONVERT unit-table hoist (PlexiSum formula engine).
// CONVERT() runs once per rendered cell. Its 176-entry unit catalogue used to
// be rebuilt on every call; it is now a single lazily built immutable table.
// Pure/cache assertions only -- no DOM, no deep diffs.
import test from "node:test";
import assert from "node:assert/strict";
import {
    EngineeringFunctions,
    clearConvertUnitsTable,
    convertUnitsTableStats,
    getConvertUnitsTable,
} from "../../src/js/suite/apps/plexisum/formula-engine/functions/engineering.js";

const convert = (value, from, to) => EngineeringFunctions.CONVERT([value, from, to], {});

test("CONVERT builds the unit table once across many cell evaluations", () => {
    clearConvertUnitsTable();
    assert.equal(convertUnitsTableStats.builds, 0, "table starts unbuilt after reset");

    const first = getConvertUnitsTable();
    assert.equal(convertUnitsTableStats.builds, 1, "first access builds the table");
    assert.ok(Object.isFrozen(first), "shared table is immutable");
    assert.ok(Object.keys(first).length >= 150, "full catalogue is present");

    for (let i = 0; i < 2000; i += 1) convert(1, "m", "cm");
    assert.equal(convertUnitsTableStats.builds, 1,
        "2000 CONVERT cell evaluations must not rebuild the table");
    assert.equal(Object.is(getConvertUnitsTable(), first), true,
        "the exact same table object is reused");
});

test("hoisted table keeps every CONVERT branch intact", () => {
    clearConvertUnitsTable();
    assert.equal(convert(1, "m", "cm"), 100);
    assert.ok(Math.abs(convert(1, "mi", "km") - 1.609344) < 1e-9);
    assert.equal(convert(32, "F", "C"), 0);
    assert.ok(Math.abs(convert(0, "C", "K") - 273.15) < 1e-9);
    assert.equal(convert(1, "kbit", "bit"), 1000);
    assert.equal(convert(1, "KIB", "bit"), 8192);
    assert.ok(Math.abs(convert(1, "at", "Pa") - 101325) < 1e-9);
    assert.throws(() => convert(1, "foo", "m"), /#N\/A/);
    assert.throws(() => convert(1, "m", "g"), /#N\/A/);
    assert.equal(convertUnitsTableStats.builds, 1,
        "a mixed batch of conversions still builds only one table");
});


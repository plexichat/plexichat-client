import { test } from "node:test";
import assert from "node:assert/strict";
import {
    STYLE_PRESETS,
    validateNamedRange,
    namedRangesFromFeatures,
    validateScenario,
    gridToText,
} from "../../src/js/suite/apps/plexisum/presets.js";

test("validateNamedRange accepts valid names and ranges", () => {
    assert.deepEqual(validateNamedRange("sales", "A1:B10"), { name: "SALES", range: "A1:B10" });
    assert.deepEqual(validateNamedRange("Tax.Rate", "$B$2"), { name: "TAX.RATE", range: "$B$2" });
});

test("validateNamedRange rejects invalid names and ranges", () => {
    assert.ok(validateNamedRange("1bad", "A1").error);
    assert.ok(validateNamedRange("has space", "A1").error);
    assert.ok(validateNamedRange("ok", "not a range").error);
});

test("namedRangesFromFeatures builds a lookup map", () => {
    const map = namedRangesFromFeatures([
        { feature_type: 'named_range', definition: { name: 'Sales', range: 'A1:B10' } },
        { feature_type: 'named_range', definition: { name: 'tax', range: 'D1' } },
        { feature_type: 'chart', definition: { type: 'column' } },
    ]);
    assert.deepEqual(map, { SALES: 'A1:B10', TAX: 'D1' });
});

test("validateScenario requires a name and cells", () => {
    assert.ok(validateScenario("", [{ row: 0, column: 0, value: 1 }]).error);
    assert.ok(validateScenario("n", []).error);
});

test("validateScenario normalizes cells and rejects bad indices", () => {
    assert.deepEqual(validateScenario("base", [{ row: 0, column: 1, value: 5 }]), {
        name: 'base',
        cells: [{ row: 0, column: 1, value: 5 }],
    });
    assert.ok(validateScenario("n", [{ row: -1, column: 0, value: 1 }]).error);
});

test("STYLE_PRESETS are well-formed style patches", () => {
    for (const [id, style] of Object.entries(STYLE_PRESETS)) {
        assert.ok(id.length > 0);
        assert.equal(typeof style, 'object');
        assert.ok(Object.keys(style).length > 0);
    }
});

test("gridToText produces tab-separated rows", () => {
    assert.equal(gridToText([['a', 'b'], [1, 2]]), 'a\tb\n1\t2');
    assert.equal(gridToText([]), '');
});

// Scalar regression for the PlexiSum criteria-operator table hoist.
// compileCriteria() runs once per SUMIF/COUNTIF/AVERAGEIF cell (and once per
// criteria pair in the *IFS forms); its old body rebuilt the six-string
// operator array on every call. It is now one lazily built frozen table.
// Pure/cache + scalar correctness assertions only -- no DOM, no deep diffs.
import test from "node:test";
import assert from "node:assert/strict";
import { createFormulaEngine } from "../../src/js/suite/apps/plexisum/formula-engine/index.js";
import {
    clearCriteriaOps,
    criteriaOpsStats,
    getCriteriaOps,
} from "../../src/js/suite/apps/plexisum/formula-engine/functions/aggregate.js";

const engine = createFormulaEngine();
function fixture() {
    const cells = new Map();
    for (let r = 0; r < 4; r += 1) {
        cells.set(`${r}:0`, { value: r + 1, formula: null, value_type: "number" });
    }
    return (sheet, row, col) => cells.get(`${row}:${col}`) ?? null;
}
const resolve = fixture();

test("criteria operator table is built once across many cell evaluations", () => {
    clearCriteriaOps();
    assert.equal(criteriaOpsStats.builds, 0, "table starts unbuilt after reset");

    const first = getCriteriaOps();
    assert.equal(criteriaOpsStats.builds, 1, "first access builds the table once");
    assert.ok(Object.isFrozen(first), "shared operator table is immutable");
    assert.deepEqual([...first], ['>=', '<=', '<>', '>', '<', '='],
        "every comparison operator is present, longest first");

    // Vary the criteria text so formula-result memoization cannot hide calls.
    for (let i = 0; i < 2000; i += 1) {
        engine.evaluate(`COUNTIF(A1:A4,">${i % 5}")`, resolve);
        engine.evaluate(`SUMIF(A1:A4,"<>${i % 5}",B1:B4)`, resolve);
    }
    assert.equal(criteriaOpsStats.builds, 1,
        "4000 SUMIF/COUNTIF cell evaluations must not rebuild the operator table");
    assert.equal(Object.is(getCriteriaOps(), first), true,
        "the exact same frozen table object is reused");
});

test("hoisted operator table keeps criteria semantics unchanged", () => {
    clearCriteriaOps();
    assert.equal(engine.evaluate('COUNTIF(A1:A4,">2")', resolve), 2, "greater-than");
    assert.equal(engine.evaluate('COUNTIF(A1:A4,">=2")', resolve), 3, "greater-or-equal");
    assert.equal(engine.evaluate('COUNTIF(A1:A4,"<3")', resolve), 2, "less-than");
    assert.equal(engine.evaluate('COUNTIF(A1:A4,"<>2")', resolve), 3, "not-equal");
    assert.equal(engine.evaluate('COUNTIFS(A1:A4,">=2",A1:A4,"<4")', resolve), 2,
        "multi-criteria pair still matched");
    assert.equal(criteriaOpsStats.builds, 1,
        "a mixed batch of operators still builds only one table");
});

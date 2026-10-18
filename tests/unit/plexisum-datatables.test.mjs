import { test } from "node:test";
import assert from "node:assert/strict";
import {
    oneVariableDataTable,
    twoVariableDataTable,
    parseValueList,
} from "../../src/js/suite/apps/plexisum/datatables.js";

test("oneVariableDataTable substitutes input values into the formula", () => {
    const result = oneVariableDataTable({
        formula: "B1*2",
        inputCell: "B1",
        values: [1, 2, 3],
        evaluate: (value) => value * 2,
    });
    assert.ok(!result.error);
    assert.deepEqual(result.headers, ["B1", "=B1*2"]);
    assert.deepEqual(result.rows, [[1, 2], [2, 4], [3, 6]]);
});

test("oneVariableDataTable keeps non-numeric results as-is", () => {
    const result = oneVariableDataTable({
        formula: "B1/0",
        inputCell: "B1",
        values: [1],
        evaluate: () => "#DIV/0!",
    });
    assert.ok(!result.error);
    assert.deepEqual(result.rows, [[1, "#DIV/0!"]]);
});

test("twoVariableDataTable builds a row x column grid", () => {
    const result = twoVariableDataTable({
        formula: "B1*C1",
        rowInput: "B1",
        rowValues: [1, 2],
        columnInput: "C1",
        columnValues: [10, 20, 30],
        evaluate: (rowValue, colValue) => rowValue * colValue,
    });
    assert.ok(!result.error);
    assert.deepEqual(result.headers, ["=B1*C1", "10", "20", "30"]);
    assert.deepEqual(result.rows, [
        ["1", 10, 20, 30],
        ["2", 20, 40, 60],
    ]);
});

test("data tables validate inputs", () => {
    assert.ok(oneVariableDataTable({ formula: "B1*2", inputCell: "B1", values: [], evaluate: () => 1 }).error);
    assert.ok(oneVariableDataTable({ formula: "B1*2", inputCell: "", values: [1], evaluate: () => 1 }).error);
    assert.ok(twoVariableDataTable({ formula: "B1*C1", rowInput: "B1", rowValues: [], columnInput: "C1", columnValues: [1], evaluate: () => 1 }).error);
});

test("parseValueList handles comma, newline, semicolon, and whitespace", () => {
    assert.deepEqual(parseValueList("1, 2, 3"), [1, 2, 3]);
    assert.deepEqual(parseValueList("1\n2\n3"), [1, 2, 3]);
    assert.deepEqual(parseValueList("1;2;3"), [1, 2, 3]);
    assert.deepEqual(parseValueList("1 2 3"), [1, 2, 3]);
    assert.deepEqual(parseValueList("a, 1.5, b"), [1.5]);
    assert.deepEqual(parseValueList(""), []);
});

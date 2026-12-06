import { test } from "node:test";
import assert from "node:assert/strict";
import { goalSeek, minimize } from "../../src/js/suite/apps/plexisum/solver.js";

test("goalSeek solves a linear equation from a guess", () => {
    const result = goalSeek({ fn: (x) => 2 * x + 3, target: 11, guess: 0 });
    assert.ok(!result.error);
    assert.ok(result.converged);
    assert.ok(Math.abs(result.value - 4) < 1e-6, `got ${result.value}`);
    assert.ok(Math.abs(result.residual) < 1e-6);
});

test("goalSeek solves a quadratic within given bounds", () => {
    // x^2 = 9 with x in [0, 10] should find x = 3.
    const result = goalSeek({ fn: (x) => x * x, target: 9, lower: 0, upper: 10 });
    assert.ok(!result.error);
    assert.ok(Math.abs(result.value - 3) < 1e-6, `got ${result.value}`);
});

test("goalSeek reports no sign change in bounds", () => {
    const result = goalSeek({ fn: (x) => x * x + 1, target: 0, lower: -5, upper: 5 });
    assert.ok(result.error);
});

test("goalSeek rejects non-finite target", () => {
    assert.ok(goalSeek({ fn: (x) => x, target: NaN }).error);
    assert.ok(goalSeek({ fn: (x) => x, target: 0, tolerance: 0 }).error);
    assert.ok(goalSeek({ fn: null, target: 0 }).error);
});

test("goalSeek respects reversed bounds", () => {
    const result = goalSeek({ fn: (x) => x, target: 5, lower: 10, upper: 0 });
    assert.ok(!result.error);
    assert.ok(Math.abs(result.value - 5) < 1e-6, `got ${result.value}`);
});

test("minimize finds a parabola minimum", () => {
    const result = minimize({ objective: (x) => (x[0] - 3) ** 2 + (x[1] + 2) ** 2, initial: [0, 0], step: 1 });
    assert.ok(!result.error);
    assert.ok(Math.abs(result.point[0] - 3) < 1e-4, `x=${result.point[0]}`);
    assert.ok(Math.abs(result.point[1] + 2) < 1e-4, `y=${result.point[1]}`);
    assert.ok(Math.abs(result.value) < 1e-6, `value=${result.value}`);
});

test("minimize projects into bounds", () => {
    const result = minimize({
        objective: (x) => x[0],
        initial: [100],
        step: 1,
        lower: [0],
        upper: [10],
    });
    assert.ok(!result.error);
    assert.ok(result.point[0] <= 10, `x=${result.point[0]}`);
    assert.ok(result.point[0] >= 0, `x=${result.point[0]}`);
});

test("minimize rejects bad inputs", () => {
    assert.ok(minimize({ objective: null, initial: [0] }).error);
    assert.ok(minimize({ objective: () => 0, initial: [] }).error);
    assert.ok(minimize({ objective: () => 0, initial: [0], tolerance: 0 }).error);
});

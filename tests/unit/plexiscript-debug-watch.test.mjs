import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateWatchExpression, formatWatchValue } from '../../src/js/plexiscript/watch.js';
const vars = { x: 3, y: 4, name: 'ada', user: { age: 36 } };
test('watch evaluates identifiers, paths and literals', () => {
    assert.deepEqual(evaluateWatchExpression('x', vars), { ok: true, value: 3 });
    assert.deepEqual(evaluateWatchExpression('user.age', vars), { ok: true, value: 36 });
    assert.deepEqual(evaluateWatchExpression('true', vars), { ok: true, value: true });
});
test('watch evaluates arithmetic with precedence', () => {
    assert.deepEqual(evaluateWatchExpression('x + y * 2', vars), { ok: true, value: 11 });
    assert.deepEqual(evaluateWatchExpression('(x + y) * 2', vars), { ok: true, value: 14 });
    assert.deepEqual(evaluateWatchExpression('-3 + y', vars), { ok: true, value: 1 });
});
test('watch evaluates comparisons and rejects unsafe expressions', () => {
    assert.deepEqual(evaluateWatchExpression('name === "ada"', vars), { ok: true, value: true });
    assert.equal(evaluateWatchExpression('missing', vars).ok, false);
    assert.equal(evaluateWatchExpression('x / 0', vars).ok, false);
    assert.equal(evaluateWatchExpression('window.alert(1)', vars).ok, false);
});
test('formatWatchValue renders values', () => {
    assert.equal(formatWatchValue('hi'), '"hi"');
    assert.equal(formatWatchValue(undefined), 'undefined');
    assert.equal(formatWatchValue({ a: 1 }), '{"a":1}');
});

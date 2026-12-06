import test from 'node:test';
import assert from 'node:assert/strict';
import { pushHistory, navigateHistory } from '../../src/js/plexiscript/history.js';
test('pushHistory trims, skips blanks and de-duplicates consecutive entries', () => {
    assert.deepEqual(pushHistory([], ' 1 + 1 '), ['1 + 1']);
    assert.deepEqual(pushHistory(['a'], '   '), ['a']);
    assert.deepEqual(pushHistory(['x'], 'x'), ['x']);
    assert.deepEqual(pushHistory(['x', 'y'], 'x'), ['x', 'y', 'x']);
});
test('pushHistory bounds history', () => {
    assert.deepEqual(pushHistory(['a', 'b', 'c'], 'd', 2), ['c', 'd']);
});
test('navigateHistory walks back and returns to live input', () => {
    const h = ['first', 'second', 'third'];
    assert.deepEqual(navigateHistory(h, 3, 'up'), { value: 'third', index: 2 });
    assert.deepEqual(navigateHistory(h, 2, 'up'), { value: 'second', index: 1 });
    assert.deepEqual(navigateHistory(h, 1, 'down'), { value: 'third', index: 2 });
    assert.deepEqual(navigateHistory(h, 2, 'down'), { value: '', index: 3 });
});
test('navigateHistory handles empty history', () => {
    assert.deepEqual(navigateHistory([], 0, 'up'), { value: '', index: 0 });
});

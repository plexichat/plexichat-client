import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp01, scrollTopFromRatio, ratioFromScrollTop, lineFromRatio, viewportRect } from '../../src/js/plexiscript/minimap-math.js';

test('clamp01 bounds ratios', () => {
    assert.equal(clamp01(-2), 0);
    assert.equal(clamp01(3), 1);
    assert.equal(clamp01('nope'), 0);
});
test('scrollTopFromRatio maps clicks to scroll offsets', () => {
    assert.equal(scrollTopFromRatio(0, 1000, 200), 0);
    assert.equal(scrollTopFromRatio(0.5, 1000, 200), 400);
    assert.equal(scrollTopFromRatio(1, 1000, 200), 800);
});
test('ratioFromScrollTop inverts scrollTopFromRatio', () => {
    assert.equal(ratioFromScrollTop(400, 1000, 200), 0.5);
});
test('lineFromRatio maps to a 1-based line', () => {
    assert.equal(lineFromRatio(0, 10), 1);
    assert.equal(lineFromRatio(0.5, 10), 6);
    assert.equal(lineFromRatio(1, 10), 10);
});
test('viewportRect keeps the indicator inside the map', () => {
    const rect = viewportRect(400, 1000, 200, 500);
    assert.equal(rect.top, 250);
    assert.ok(rect.height >= 10 && rect.height <= 500);
});

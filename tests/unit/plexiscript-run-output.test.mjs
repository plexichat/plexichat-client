import test from 'node:test';
import assert from 'node:assert/strict';
import { OUTPUT_LEVELS, normalizeLevel, matchesOutputFilter, filterOutput } from '../../src/js/plexiscript/output-filter.js';
const entries = [
    { kind: 'cmd', text: '$ run app.js' },
    { kind: 'log', text: 'hello world' },
    { kind: 'stderr', text: 'TypeError: bad' },
    { kind: 'warn', text: 'careful' },
];
test('normalizeLevel folds event kinds', () => {
    assert.equal(normalizeLevel('stderr'), 'error');
    assert.equal(normalizeLevel('info'), 'log');
    assert.equal(normalizeLevel('warning'), 'warn');
});
test('matchesOutputFilter applies level and query', () => {
    assert.equal(matchesOutputFilter(entries[2], { level: 'error' }), true);
    assert.equal(matchesOutputFilter(entries[2], { level: 'log' }), false);
    assert.equal(matchesOutputFilter(entries[1], { query: 'WORLD' }), true);
});
test('filterOutput preserves order and supports combined filters', () => {
    assert.deepEqual(filterOutput(entries, { level: 'all' }), entries);
    assert.deepEqual(filterOutput(entries, { level: 'error', query: 'type' }), [entries[2]]);
    assert.deepEqual(OUTPUT_LEVELS, ['all', 'log', 'warn', 'error', 'cmd']);
});

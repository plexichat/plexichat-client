import test from 'node:test';
import assert from 'node:assert/strict';

import { fuzzyScore, fuzzySearch } from '../../src/js/plexiscript/fuzzy.js';

const files = [
    { id: '1', name: 'app.js' },
    { id: '2', name: 'utils/helpers.js' },
    { id: '3', name: 'README.md' },
    { id: '4', name: 'app.test.js' },
];

test('fuzzyScore treats an empty query as a neutral match', () => {
    assert.equal(fuzzyScore('', 'anything'), 0);
});

test('fuzzyScore ranks exact and prefix matches above subsequence matches', () => {
    assert.ok(fuzzyScore('app.js', 'app.js') > fuzzyScore('app.js', 'a-p-p.js'));
    assert.ok(fuzzyScore('app', 'app.js') > fuzzyScore('app', 'utils/app.js'));
    assert.ok(fuzzyScore('app', 'xapyp') >= 0);
});

test('fuzzyScore is case-insensitive and rejects non-subsequences', () => {
    assert.ok(fuzzyScore('APP', 'app.js') >= 0);
    assert.equal(fuzzyScore('zzz', 'app.js'), -1);
    assert.equal(fuzzyScore('abc', ''), -1);
});

test('fuzzySearch returns matches ranked, preserving original items', () => {
    const out = fuzzySearch('app', files, 10);
    assert.equal(out[0].id, '1'); // exact prefix wins
    assert.ok(out.some((f) => f.id === '4'));
    assert.ok(!out.some((f) => f.id === '3'));
});

test('fuzzySearch respects the limit and returns [] without a match', () => {
    assert.equal(fuzzySearch('', files, 2).length, 2);
    assert.deepEqual(fuzzySearch('nothing-here', files), []);
});

test('fuzzySearch accepts plain string candidates', () => {
    assert.deepEqual(fuzzySearch('hel', ['helpers.js', 'main.js']), ['helpers.js']);
});

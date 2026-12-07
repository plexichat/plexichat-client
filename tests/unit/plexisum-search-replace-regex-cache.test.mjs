import test from 'node:test';
import assert from 'node:assert/strict';

// Scalar/cache regression: no DOM is needed for the pure find/replace helpers.
const {
    DEFAULT_REGEX_CACHE_LIMIT,
    createSearchRegexCache,
    getSearchRegexCache,
    buildMatcher,
    findMatches,
    matchPositions,
    replaceText,
} = await import('../../src/js/suite/apps/plexisum/local-viewer/search-replace.js');

function makeSheet(rows) {
    const cells = new Map();
    rows.forEach((value, i) => cells.set(i, { row: i, column: 0, value }));
    return { id: 'S', name: 'Sheet', cells };
}

test('search regex cache reuses one compiled expression for repeated matchers', () => {
    const cache = createSearchRegexCache(8);
    const first = cache.regexFor(buildMatcher({ text: 'c.t', useRegex: true }));
    const second = cache.regexFor(buildMatcher({ text: 'c.t', useRegex: true }));
    assert.equal(Object.is(first, second), true, 'same source+flags reuses the exact RegExp object');
    assert.equal(cache.stats.misses === 1, true, 'compiled only once');
    assert.equal(cache.stats.hits === 1, true, 'second lookup counted as a hit');
});

test('search regex cache is bounded and evicts oldest entries', () => {
    const limit = 4;
    const cache = createSearchRegexCache(limit);
    for (let i = 0; i < limit + 6; i++) {
        cache.regexFor(buildMatcher({ text: `pat-${i}`, useRegex: true }));
    }
    assert.equal(cache.size === limit, true, 'never exceeds the bound');
    assert.equal(cache.stats.evictions > 0, true, 'old entries were evicted');
    assert.equal(cache.stats.limit === limit, true, 'respects configured limit');
    assert.equal(DEFAULT_REGEX_CACHE_LIMIT > 0, true, 'default limit is a positive bound');
});

test('findMatches compiles the regex once for a whole sheet of rows', () => {
    const cache = getSearchRegexCache();
    cache.clear();
    const rows = Array.from({ length: 200 }, (_, i) => `row ${i} beta`);
    const query = buildMatcher({ text: 'beta', useRegex: true });
    const matches = findMatches({ sheets: [makeSheet(rows)], scope: 'all', query });
    assert.equal(matches.length === 200, true, 'every row matched');
    assert.equal(cache.stats.misses === 1, true, 'one construction for all 200 rows');
    assert.equal(cache.stats.hits >= 199, true, 'remaining rows reused the compiled expression');
});

test('cached global regex stays deterministic across repeated calls and replacements', () => {
    const query = buildMatcher({ text: 'c.t', useRegex: true });
    const positionsA = matchPositions('cat cut c.t', query);
    const positionsB = matchPositions('cat cut c.t', query);
    assert.equal(
        JSON.stringify(positionsA) === JSON.stringify(positionsB),
        true,
        'no lastIndex drift between calls',
    );
    assert.equal(positionsA.length === 3, true, 'all three matches found');
    assert.equal(replaceText('cat cut', 'X', query) === 'X X', true, 'replaceText works with the shared regex');
});

// Scalar regression: PlexiScribe's DOM -> model walk reads a handful of fixed
// CSS property names from every styled <span> on every editor change. The old
// extractCssProp() compiled a fresh RegExp for every one of those reads. The
// bounded cache must compile each distinct property at most once and reuse it
// thereafter. Pure/cache assertions only -- no DOM, no deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';

const {
    DEFAULT_CSS_PROP_REGEX_CACHE_LIMIT,
    createCssPropRegexCache,
    getCssPropRegexCache,
} = await import('../../src/js/plexiscribe/editor.js');

const PROPS = ['color', 'background-color', 'font-family', 'font-size'];

test('css prop regex cache compiles a repeated property only once', () => {
    const cache = createCssPropRegexCache(8);
    const first = cache.regexFor('color');
    const second = cache.regexFor('color');
    assert.equal(Object.is(first, second), true, 'same prop reuses the exact RegExp object');
    assert.equal(cache.stats.misses, 1, 'compiled once');
    assert.equal(cache.stats.hits, 1, 'second lookup counted as a hit');
    assert.equal(cache.size, 1, 'one cached entry');
});

test('repeated DOM-walk reads are bounded, not one compile per read', () => {
    const cache = createCssPropRegexCache(8);
    const reads = 500;
    for (let i = 0; i < reads; i++) cache.regexFor(PROPS[i % PROPS.length]);
    assert.equal(cache.stats.misses, PROPS.length, 'only the four distinct props compile');
    assert.equal(cache.stats.hits, reads - PROPS.length, 'all remaining reads are hits');
    assert.equal(cache.size, PROPS.length, 'cache holds exactly the four props');
    assert.equal(cache.stats.misses <= DEFAULT_CSS_PROP_REGEX_CACHE_LIMIT, true,
        'construction count is bounded by the cache limit');
});

test('cache is bounded and evicts the oldest property', () => {
    const limit = 2;
    const cache = createCssPropRegexCache(limit);
    for (const prop of PROPS) cache.regexFor(prop);
    assert.equal(cache.size <= limit, true, 'never exceeds the bound');
    assert.equal(cache.size, limit, 'fills to the bound');
    assert.equal(cache.stats.evictions, PROPS.length - limit, 'oldest entries were evicted');
    assert.equal(cache.stats.limit, limit, 'respects the configured limit');
});

test('shared cache keeps regex semantics identical across repeated reads', () => {
    const cache = getCssPropRegexCache();
    cache.clear();
    const re = cache.regexFor('color');
    assert.equal(re.test('color: red'), true);
    assert.equal(re.test('; color :blue'), true);
    assert.equal(re.test('background-color: red'), false,
        'property must start at a declaration boundary, not mid-name');
    assert.equal(re.test('color: red'), true, 'reuse does not drift across reads');
    assert.equal(cache.stats.misses, 1, 'shared cache compiled the pattern once');
});

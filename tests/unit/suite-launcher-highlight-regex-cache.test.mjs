import test from 'node:test';
import assert from 'node:assert/strict';

// Pure-function + cache regression: no DOM is needed for splitHighlight.
const {
    DEFAULT_REGEX_CACHE_LIMIT,
    createHighlightRegexCache,
    getHighlightRegexCache,
    splitHighlight,
} = await import('../../src/js/suite/launcher/highlight.js');

test('highlight regex cache reuses the compiled expression for a repeated needle', () => {
    const cache = createHighlightRegexCache(8);
    const first = cache.regexFor('launch');
    const second = cache.regexFor('launch');
    assert.equal(Object.is(first, second), true, 'same needle reuses the exact RegExp object');
    assert.equal(cache.stats.misses === 1, true, 'compiled only once');
    assert.equal(cache.stats.hits === 1, true, 'second lookup counted as a hit');
    assert.equal(cache.size === 1, true, 'one cached entry');
});

test('highlight regex cache is bounded and evicts the oldest entries', () => {
    const limit = 4;
    const cache = createHighlightRegexCache(limit);
    for (let i = 0; i < limit + 5; i++) cache.regexFor(`query-${i}`);
    assert.equal(cache.size <= limit, true, 'never exceeds the bound');
    assert.equal(cache.size === limit, true, 'fills up to the bound');
    assert.equal(cache.stats.evictions > 0, true, 'old entries were evicted');
    assert.equal(cache.stats.limit === limit, true, 'respects the configured limit');
    assert.equal(DEFAULT_REGEX_CACHE_LIMIT > 0, true, 'default limit is a positive bound');
});

test('clear resets all cache state', () => {
    const cache = createHighlightRegexCache(4);
    cache.regexFor('x');
    cache.regexFor('x');
    cache.clear();
    assert.equal(cache.size === 0, true, 'empty after clear');
    assert.equal(
        cache.stats.hits === 0 && cache.stats.misses === 0 && cache.stats.evictions === 0,
        true,
        'counters reset after clear',
    );
});

test('splitHighlight reuses the shared cache across repeated equal queries', () => {
    const cache = getHighlightRegexCache();
    cache.clear();
    const text = 'Alpha LAUNCH beta launch';
    const trimmed = splitHighlight(text, '  launch  ');
    const plain = splitHighlight(text, 'launch');
    assert.equal(cache.stats.misses === 1, true, 'trimmed queries share one compile');
    assert.equal(cache.stats.hits >= 1, true, 'second call was a cache hit');
    assert.equal(
        JSON.stringify(trimmed) === JSON.stringify(plain),
        true,
        'trimmed and plain queries yield identical segments',
    );
});

test('reused global regex stays deterministic and literal-safe', () => {
    const cache = getHighlightRegexCache();
    cache.clear();
    const run = () => splitHighlight('a.b aXb a.b', 'a.b');
    const a = run();
    const b = run();
    const c = run();
    assert.equal(
        JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(b) === JSON.stringify(c),
        true,
        'repeated calls with a cached global regex are identical (no lastIndex drift)',
    );
    assert.equal(a.filter((part) => part.match).length === 2, true, 'two literal matches');
    assert.equal(a.map((part) => part.text).join('') === 'a.b aXb a.b', true, 'original text preserved');
    assert.equal(
        a.some((part) => part.match === false && part.text.trim() === 'aXb'),
        true,
        'regex dot is treated literally, not as a wildcard',
    );
});

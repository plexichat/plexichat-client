import test from 'node:test';
import assert from 'node:assert/strict';

// Pure-function + cache regression: no DOM is needed for splitHighlight.
const {
    DEFAULT_SEGMENT_CACHE_LIMIT,
    createHighlightSegmentsCache,
    getHighlightSegmentsCache,
    getHighlightRegexCache,
    splitHighlight,
} = await import('../../src/js/suite/launcher/highlight.js');

test('segment cache reuses the exact segments array for a repeated (text, query)', () => {
    const cache = createHighlightSegmentsCache(8);
    const a = cache.segmentsFor('Alpha launch beta', 'launch');
    const b = cache.segmentsFor('Alpha launch beta', 'launch');
    assert.equal(Object.is(a, b), true, 'same inputs return the identical array object');
    assert.equal(cache.stats.misses === 1, true, 'split computed only once');
    assert.equal(cache.stats.hits === 1, true, 'second lookup counted as a hit');
    assert.equal(cache.size === 1, true, 'one cached entry');
});

test('segment cache avoids re-splitting: a cached hit never recompiles the regex', () => {
    const segments = getHighlightSegmentsCache();
    const regex = getHighlightRegexCache();
    segments.clear();
    regex.clear();

    const text = 'Project meeting notes and planning';
    segments.segmentsFor(text, 'meeting');
    segments.segmentsFor(text, 'meeting');
    segments.segmentsFor(text, 'meeting');

    assert.equal(segments.stats.misses === 1, true, 'derived once across three identical calls');
    assert.equal(segments.stats.hits === 2, true, 'two calls served from the segment cache');
    assert.equal(
        regex.stats.misses === 1 && regex.stats.hits === 0,
        true,
        'splitHighlight (and its regex cache) runs only on the single segment miss',
    );
});

test('distinct text or query pairs miss separately and yield correct segments', () => {
    const cache = createHighlightSegmentsCache(8);
    const a = cache.segmentsFor('meeting notes', 'meet');
    const b = cache.segmentsFor('meeting notes', 'notes');
    const c = cache.segmentsFor('other text', 'meet');
    assert.equal(Object.is(a, b), false, 'different query -> different segments array');
    assert.equal(Object.is(a, c), false, 'different text -> different segments array');
    assert.equal(cache.stats.misses === 3, true, 'three distinct derivations');
    assert.equal(a.map((p) => p.text).join('') === 'meeting notes', true, 'text preserved');
    assert.equal(a.filter((p) => p.match).map((p) => p.text).join('') === 'meet', true, 'query matched');
});

test('composite key is collision-free for ambiguous text/query splits', () => {
    const cache = createHighlightSegmentsCache(8);
    // Same concatenation, different boundary between text and query.
    const a = cache.segmentsFor('ab', 'cd');
    const b = cache.segmentsFor('a', 'bcd');
    assert.equal(Object.is(a, b), false, 'length prefix keeps the two pairs distinct');
    assert.equal(cache.stats.misses === 2, true, 'both were derived independently');
    assert.equal(a.map((p) => p.text).join('') === 'ab', true, 'first text preserved');
    assert.equal(b.map((p) => p.text).join('') === 'a', true, 'second text preserved');
});

test('segment cache is bounded and evicts the oldest entries', () => {
    const limit = 4;
    const cache = createHighlightSegmentsCache(limit);
    for (let i = 0; i < limit + 5; i++) cache.segmentsFor(`text-${i}`, 'x');
    assert.equal(cache.size <= limit, true, 'never exceeds the bound');
    assert.equal(cache.size === limit, true, 'fills up to the bound');
    assert.equal(cache.stats.evictions > 0, true, 'old entries evicted');
    assert.equal(cache.stats.limit === limit, true, 'respects configured limit');
    assert.equal(DEFAULT_SEGMENT_CACHE_LIMIT > 0, true, 'default limit is a positive bound');
});

test('clear resets all segment-cache state', () => {
    const cache = createHighlightSegmentsCache(4);
    cache.segmentsFor('hello', 'ell');
    cache.segmentsFor('hello', 'ell');
    cache.clear();
    assert.equal(cache.size === 0, true, 'empty after clear');
    assert.equal(
        cache.stats.hits === 0 && cache.stats.misses === 0 && cache.stats.evictions === 0,
        true,
        'counters reset after clear',
    );
});

test('splitHighlight behavior is unchanged through the cache (literal, case-insensitive, lossless)', () => {
    const segments = getHighlightSegmentsCache();
    segments.clear();
    const run = () => splitHighlight('a.b aXb A.B a.b', 'a.b');
    const a = run();
    const b = run();
    assert.equal(JSON.stringify(a) === JSON.stringify(b), true, 'cached results are deterministic');
    assert.equal(a.filter((p) => p.match).length === 3, true, 'three literal matches');
    assert.equal(a.map((p) => p.text).join('') === 'a.b aXb A.B a.b', true, 'original text preserved');
    assert.equal(
        a.some((p) => p.match === false && p.text.trim() === 'aXb'),
        true,
        'regex dot stays literal, not a wildcard',
    );
    // The cached path must emit byte-for-byte the same segments as the
    // un-cached splitHighlight it wraps.
    const cached = segments.segmentsFor('a.b aXb A.B a.b', 'a.b');
    assert.equal(JSON.stringify(cached) === JSON.stringify(a), true, 'cached segments equal uncached split');
});

test('empty query still short-circuits without touching the segment cache', () => {
    const segments = getHighlightSegmentsCache();
    segments.clear();
    const parts = splitHighlight('hello', '   ');
    assert.equal(parts.length === 1 && parts[0].text === 'hello' && parts[0].match === false, true, 'single plain segment');
    assert.equal(segments.stats.misses === 0 && segments.stats.hits === 0, true, 'cache untouched');
});

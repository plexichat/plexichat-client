import test from 'node:test';
import assert from 'node:assert/strict';

// Scalar regression for the no-query fast path in highlightText. The launcher
// calls setHighlightedText(title, text, cardQuery()) for every visible card and
// cardQuery() is '' whenever no search is active -- the common case. Previously
// that filled the bounded 128-entry segment cache with one plain segment per
// card, entries that can never be hits (the caller just sets textContent),
// wasting memory and evicting entries that could be reused once a query exists.
// No DOM is needed: the fast path returns null before any fragment is built.
const {
    getHighlightSegmentsCache,
    highlightText,
} = await import('../../src/js/suite/launcher/highlight.js');

test('highlightText with a blank query bypasses the segment cache', () => {
    const cache = getHighlightSegmentsCache();
    cache.clear();
    const result = highlightText('Alpha launch beta', '   ');
    assert.equal(result, null, 'no fragment for a blank query');
    assert.equal(cache.size === 0, true, 'no entry cached for a blank query');
    assert.equal(
        cache.stats.misses === 0 && cache.stats.hits === 0 && cache.stats.evictions === 0,
        true,
        'cache is untouched on the no-query fast path',
    );
});

test('repeated no-query renders never populate the bounded cache', () => {
    const cache = getHighlightSegmentsCache();
    cache.clear();
    for (let i = 0; i < 500; i += 1) {
        assert.equal(highlightText(`Card title ${i}`, ''), null);
    }
    assert.equal(cache.size === 0, true, '500 no-query cards stay out of the cache');
    assert.equal(cache.stats.misses === 0, true, 'no segment derivations were performed');
});

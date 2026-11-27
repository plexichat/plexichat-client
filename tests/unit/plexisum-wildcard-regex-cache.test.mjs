import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createWildcardRegexCache,
    getWildcardRegexCache,
    WILDCARD_REGEX_CACHE_CAP,
    wildcardPatternMatch,
} from '../../src/js/suite/apps/plexisum/formula-engine/functions/aggregate.js';
import { LookupFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/lookup.js';

test('wildcard regex cache reuses one compiled expression and is FIFO bounded', () => {
    const cache = createWildcardRegexCache(3);
    const first = cache.regexFor('tw*');
    assert.equal(cache.regexFor('tw*'), first);
    assert.equal(cache.stats.misses, 1);
    assert.equal(cache.stats.hits, 1);

    for (let i = 0; i < 10; i += 1) cache.regexFor(`p${i}*`);
    assert.equal(cache.size, 3);
    assert.ok(cache.stats.evictions >= 1);
    assert.ok(cache.size <= cache.stats.limit);

    cache.clear();
    assert.equal(cache.size, 0);
    assert.equal(cache.stats.misses, 0);
    assert.equal(cache.stats.hits, 0);
    assert.equal(cache.stats.evictions, 0);
});

test('exact MATCH wildcard scan compiles once for the whole row loop', () => {
    const cache = getWildcardRegexCache();
    cache.clear();
    const rows = Array.from({ length: 500 }, (_, i) => `row-${i}`).concat('two');
    assert.equal(LookupFunctions.MATCH(['tw*', rows, 0], {}), 501);
    assert.equal(cache.stats.misses, 1);
    assert.equal(cache.stats.hits, 500);
    assert.ok(cache.size <= WILDCARD_REGEX_CACHE_CAP);

    assert.equal(LookupFunctions.MATCH(['tw*', rows, 0], {}), 501);
    assert.equal(cache.stats.misses, 1);
    assert.equal(cache.stats.hits, 1001);
});

test('cached compilation preserves wildcard semantics', () => {
    assert.equal(wildcardPatternMatch('tw*', 'two'), true);
    assert.equal(wildcardPatternMatch('tw*', 'nope'), false);
    assert.equal(wildcardPatternMatch('tw~*', 'tw*'), true);
});

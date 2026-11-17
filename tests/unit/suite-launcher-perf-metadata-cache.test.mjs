import test from 'node:test';
import assert from 'node:assert/strict';

const {
    DEFAULT_CACHE_LIMIT,
    createMetadataCache,
    stashMetaSignature,
    getMetadataCache,
    cachedFormatDate,
    cachedFormatSize,
} = await import('../../src/js/suite/launcher/metadata-cache.js');

test('repeated formatted metadata reuses the cached value', () => {
    const cache = createMetadataCache(8);
    let computes = 0;
    const compute = () => { computes += 1; return 'text/plain · 20 B'; };
    assert.equal(cache.get('stash-meta:1', 'sig-a', compute), 'text/plain · 20 B');
    assert.equal(cache.get('stash-meta:1', 'sig-a', compute), 'text/plain · 20 B');
    assert.equal(computes, 1, 'unchanged signature is not recomputed');
    assert.equal(cache.stats.hits, 1);
    assert.equal(cache.stats.misses, 1);
});

test('a changed signature invalidates and recomputes the entry', () => {
    const cache = createMetadataCache(8);
    let n = 0;
    const compute = () => `value-${++n}`;
    assert.equal(cache.get('k', 'v1', compute), 'value-1');
    assert.equal(cache.get('k', 'v2', compute), 'value-2');
    assert.equal(cache.get('k', 'v2', compute), 'value-2');
    assert.equal(cache.stats.misses, 2);
    assert.equal(cache.size, 1, 'the replaced entry does not leak');
});

test('the cache is bounded (LRU eviction) and clearable', () => {
    const cache = createMetadataCache(3);
    for (let i = 0; i < 10; i += 1) cache.get(`k${i}`, 's', () => i);
    assert.equal(cache.size, 3);
    assert.equal(cache.stats.evictions, 7);
    assert.equal(cache.has('k9'), true, 'most-recent entry survives');
    assert.equal(cache.has('k0'), false, 'oldest entry was evicted');
    cache.clear();
    assert.equal(cache.size, 0);
    assert.equal(cache.stats.evictions, 0);
    assert.ok(DEFAULT_CACHE_LIMIT >= 1);
});

test('stash signature covers size/timestamp/type fields', () => {
    const item = { id: 1, updated_at: 100, metadata: { size: 20, content_type: 'text/plain' }, item_type: 'file', scope: 'personal' };
    const sig = stashMetaSignature(item);
    assert.equal(sig, stashMetaSignature({ ...item }));
    assert.notEqual(sig, stashMetaSignature({ ...item, metadata: { ...item.metadata, size: 21 } }));
    assert.notEqual(sig, stashMetaSignature({ ...item, updated_at: 200 }));
});

test('cached date/size formatters are shared and bounded', () => {
    const cache = createMetadataCache(16);
    const d1 = cachedFormatDate(0, cache);
    assert.equal(d1, '');
    const stamp = 1_700_000_000_000;
    const a = cachedFormatDate(stamp, cache);
    assert.equal(cachedFormatDate(stamp, cache), a);
    assert.equal(cachedFormatSize(20, cache), '20 B');
    assert.equal(cachedFormatSize(2048, cache), '2.0 KB');
    assert.equal(cachedFormatSize(20, cache), '20 B');
    assert.ok(cache.size >= 2);
    assert.equal(getMetadataCache(), getMetadataCache());
});

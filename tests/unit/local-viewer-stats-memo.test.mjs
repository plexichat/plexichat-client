import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    formatStatNumber,
    clearSelectionStatsCaches,
    getSelectionStatsCacheStats,
    createStatsStrip,
    STAT_FORMAT_CACHE_CAP,
} = await import('../../src/js/suite/apps/plexisum/local-viewer/selection-stats.js');

test('formatStatNumber keeps exact output for finite and invalid values', () => {
    clearSelectionStatsCaches();
    assert.equal(formatStatNumber(0), '0');
    assert.equal(formatStatNumber(0.3), '0.3');
    assert.equal(formatStatNumber(1234.5), '1,234.5');
    assert.equal(formatStatNumber(-9876.54321), '-9,876.54321');
    assert.equal(formatStatNumber(null), '—');
    assert.equal(formatStatNumber(undefined), '—');
    assert.equal(formatStatNumber(NaN), '—');
    assert.equal(formatStatNumber(Infinity), '—');
});

test('repeated values hit the memo and build only one Intl formatter', () => {
    clearSelectionStatsCaches();
    for (let i = 0; i < 40; i += 1) formatStatNumber(42.25);
    const s = getSelectionStatsCacheStats();
    assert.equal(s.misses, 1, 'a fresh value is formatted once');
    assert.equal(s.hits, 39, 'every repeat is served from the memo');
    assert.equal(s.formatterCreates, 1, 'the Intl formatter is constructed once');
    assert.equal(s.size, 1);
});

test('memo is a bounded LRU: distinct values evict the oldest at the cap', () => {
    clearSelectionStatsCaches();
    const total = STAT_FORMAT_CACHE_CAP + 10;
    for (let i = 0; i < total; i += 1) formatStatNumber(i + 0.5);
    let s = getSelectionStatsCacheStats();
    assert.equal(s.size, STAT_FORMAT_CACHE_CAP, 'cache never exceeds the cap');
    assert.equal(s.evictions, 10, 'the overflow entries were evicted');
    assert.equal(s.misses, total);

    // The oldest values are gone (re-formatted as a miss on next access);
    // a still-cached value hits.
    const before = getSelectionStatsCacheStats();
    formatStatNumber(0.5); // evicted oldest -> miss
    assert.equal(getSelectionStatsCacheStats().misses, before.misses + 1);
    const survivor = 100.5;
    const hitsBefore = getSelectionStatsCacheStats().hits;
    assert.equal(formatStatNumber(survivor), '100.5');
    assert.equal(getSelectionStatsCacheStats().hits, hitsBefore + 1);

    // Touch an entry to refresh recency, then fill past the cap again: the
    // touched entry must survive while an untouched one is evicted.
    clearSelectionStatsCaches();
    formatStatNumber(1.5); // MRU candidate
    for (let i = 10; i < 10 + STAT_FORMAT_CACHE_CAP - 1; i += 1) formatStatNumber(i + 0.5);
    s = getSelectionStatsCacheStats();
    assert.equal(s.size, STAT_FORMAT_CACHE_CAP);
    const hitsBeforeFill = s.hits;
    formatStatNumber(1.5);
    assert.equal(getSelectionStatsCacheStats().hits, hitsBeforeFill + 1, 'recently used entry survived');
});

test('stats strip bursts reuse the memo across sum/average/aria updates', () => {
    const strip = createStatsStrip(window.document);
    clearSelectionStatsCaches(); // ignore the strip constructor's initial 0/null render
    for (let i = 0; i < 25; i += 1) {
        strip.update({ count: 3, sum: 7.5, average: 2.5 }, 'A1:B2');
    }
    assert.equal(strip.querySelector('.psst-sum').textContent, 'Sum: 7.5');
    assert.equal(strip.querySelector('.psst-average').textContent, 'Average: 2.5');
    const s = getSelectionStatsCacheStats();
    assert.equal(s.misses, 2, 'only the distinct sum and average are formatted');
    assert.ok(s.hits >= 98, 'repeated strip updates are served from the memo');
    assert.equal(s.formatterCreates, 1);
});

test('clearSelectionStatsCaches resets memo and diagnostics', () => {
    formatStatNumber(9);
    formatStatNumber(9);
    assert.ok(getSelectionStatsCacheStats().size > 0);
    clearSelectionStatsCaches();
    const s = getSelectionStatsCacheStats();
    assert.deepEqual(s, { size: 0, cap: STAT_FORMAT_CACHE_CAP, hits: 0, misses: 0, evictions: 0, formatterCreates: 0 });
});

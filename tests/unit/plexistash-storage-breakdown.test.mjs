import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import fs from 'node:fs';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    STORAGE_CATEGORIES,
    normalizeStorageBreakdown,
    breakdownPercentages,
    renderStorageBreakdown,
} = await import('../../src/js/suite/apps/plexistash/storage-breakdown.js');

test('normalizeStorageBreakdown maps aliases, merges duplicates and drops zeros', () => {
    const rows = normalizeStorageBreakdown({
        files: 100, images: 50, video: 50, note: 25, links: 0, unknown_thing: 10,
    });
    assert.deepEqual(rows.map((r) => r.key), ['files', 'media', 'notes', 'other']);
    assert.equal(rows.find((r) => r.key === 'media').bytes, 100, 'images + video merge into media');
    assert.equal(rows.find((r) => r.key === 'other').bytes, 10);
    assert.ok(!rows.some((r) => r.key === 'links'), 'zero categories are omitted');
    assert.equal(STORAGE_CATEGORIES.length, 5);
});

test('normalizeStorageBreakdown accepts an array of category entries', () => {
    const rows = normalizeStorageBreakdown([
        { category: 'files', bytes: 20 },
        { category: 'files', size_bytes: 30 },
        { key: 'audio', used_bytes: 50 },
        { name: 'notes', total: 10 },
    ]);
    assert.equal(rows.find((r) => r.key === 'files').bytes, 50);
    assert.equal(rows.find((r) => r.key === 'media').bytes, 50);
    assert.equal(rows.find((r) => r.key === 'notes').bytes, 10);
    assert.deepEqual(normalizeStorageBreakdown(null), []);
});

test('breakdownPercentages sums to 100 with no negative values', () => {
    const rows = [{ bytes: 1 }, { bytes: 1 }, { bytes: 1 }];
    const percents = breakdownPercentages(rows);
    assert.equal(percents.reduce((a, b) => a + b, 0), 100);
    assert.ok(percents.every((p) => p >= 0));
    assert.deepEqual(breakdownPercentages([]), []);
    assert.deepEqual(breakdownPercentages([{ bytes: 0 }]), []);
});

test('renderStorageBreakdown renders a labelled stacked bar and a legend', () => {
    const node = renderStorageBreakdown({
        breakdown: { files: 60, media: 30, notes: 10 },
        usedBytes: 100,
        formatBytes: (n) => `${n} B`,
    });
    assert.ok(node);
    const bar = node.querySelector('.plexistash-storage-breakdown-bar');
    assert.equal(bar.getAttribute('role'), 'img');
    assert.match(bar.getAttribute('aria-label'), /Files 60%/);
    const segments = bar.querySelectorAll('.plexistash-storage-breakdown-segment');
    assert.equal(segments.length, 3);
    assert.equal(segments[0].style.width, '60%');
    const legend = node.querySelectorAll('.plexistash-storage-breakdown-item');
    assert.equal(legend.length, 3);
    assert.match(legend[0].textContent, /60 B · 60%/);
});

test('renderStorageBreakdown returns null when there is no category data', () => {
    assert.equal(renderStorageBreakdown({ breakdown: {} }), null);
    assert.equal(renderStorageBreakdown(), null);
});

test('hydrateStashStorage integrates the breakdown from quota responses', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /renderStorageBreakdown/);
    assert.match(source, /status\.breakdown \|\| status\.categories/);
});

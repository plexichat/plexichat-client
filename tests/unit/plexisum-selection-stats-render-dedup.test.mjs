// Perf regression: createStatsStrip().update() rewrote all four spans and the
// aria-label on every call. Selection drags and paint bursts call it repeatedly
// with identical bounds and cell values, so those DOM writes are wasted work on
// the PlexiSum info strip. The strip is a pure function of (label, count,
// formatted sum, formatted average); an identical repaint must write nothing.
// This test counts textContent writes on the spans (scalars only) and never
// deep-diffs happy-dom objects (512 MB OOM here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createStatsStrip } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/selection-stats.js'
);

function harness() {
    const strip = createStatsStrip(window.document);
    const spans = ['psst-range', 'psst-count', 'psst-sum', 'psst-average']
        .map((c) => strip.querySelector('.' + c));
    assert.equal(spans.length, 4, 'all four stats spans exist');
    let writes = 0;
    for (const s of spans) {
        let desc;
        let p = s;
        while (p && !(desc = Object.getOwnPropertyDescriptor(p, 'textContent'))) {
            p = Object.getPrototypeOf(p);
        }
        if (!desc || typeof desc.set !== 'function') throw new Error('textContent accessor not found');
        Object.defineProperty(s, 'textContent', {
            configurable: true,
            get() { return desc.get.call(this); },
            set(v) { writes += 1; return desc.set.call(this, v); },
        });
    }
    return { strip, get writes() { return writes; } };
}

const STATS = { count: 4, sum: 42, average: 10.5 };

test('an unchanged selection stats model does not rebuild the strip', () => {
    const h = harness();
    h.strip.update(STATS, 'A1:B2');
    assert.equal(h.writes, 4, 'first paint writes the four spans once');
    const firstSum = h.strip.querySelector('.psst-sum');

    h.strip.update(STATS, 'A1:B2');
    h.strip.update(STATS, 'A1:B2');
    assert.equal(h.writes, 4, 'identical model must not write again');
    assert.equal(h.strip.querySelector('.psst-sum'), firstSum, 'span node is reused');
    assert.equal(h.strip.querySelector('.psst-sum').textContent, 'Sum: 42');
});

test('a changed count rebuilds the strip exactly once', () => {
    const h = harness();
    h.strip.update(STATS, 'A1:B2');
    h.strip.update({ ...STATS, count: 5 }, 'A1:B2');
    assert.equal(h.writes, 8, 'one full repaint for the changed count');
    assert.equal(h.strip.querySelector('.psst-count').textContent, 'Count: 5');
    h.strip.update({ ...STATS, count: 5 }, 'A1:B2');
    assert.equal(h.writes, 8, 'unchanged again is skipped');
});

test('changed numbers and a changed label are part of the signature', () => {
    const h = harness();
    h.strip.update(STATS, 'A1:B2');
    h.strip.update({ count: 5, sum: 50, average: 12.5 }, 'A1:B2');
    assert.equal(h.writes, 8, 'changed sum/average repaint once');
    assert.equal(h.strip.querySelector('.psst-sum').textContent, 'Sum: 50');
    assert.equal(h.strip.querySelector('.psst-average').textContent, 'Average: 12.5');
    h.strip.update({ count: 5, sum: 50, average: 12.5 }, 'A1:B3');
    assert.equal(h.writes, 12, 'a changed range label repaints once');
    assert.equal(h.strip.querySelector('.psst-range').textContent, 'A1:B3');
    assert.equal(h.strip.getAttribute('aria-label'),
        'A1:B3. 5 cells selected. Sum 50. Average 12.5.');
});

test('an externally cleared strip is rebuilt', () => {
    const h = harness();
    h.strip.update(STATS, 'A1:B2');
    const before = h.writes;
    h.strip.innerHTML = '';
    h.strip.update(STATS, 'A1:B2');
    assert.ok(h.writes > before, 'cleared spans force a repaint');
    assert.equal(h.strip.querySelector('.psst-sum').textContent, 'Sum: 42', 'spans restored');
});

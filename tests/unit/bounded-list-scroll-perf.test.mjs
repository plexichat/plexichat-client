// Perf regression for BoundedList scroll handling.
//
// The scroll listener used to call `_build()` on every coalesced scroll frame,
// which re-scanned every key in the window and replaced the whole mounted DOM
// subtree even when the [start,end) slice had not moved. Scrolling inside one
// row band therefore did O(window) key work + a full `replaceChildren` per
// frame, hundreds of times per second. The listener now routes through
// `update()`, which computes the slice once and short-circuits unchanged
// frames: O(1) while scrolling in place, O(window) only on an actual swap.
//
// Operation counts (deterministic) are the primary assertion; wall-clock
// numbers are reported via t.diagnostic but never asserted (CI noise).

import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

// Count full DOM subtree replacements (the expensive part of a window rebuild).
let replaceChildrenCalls = 0;
const originalReplaceChildren = window.Element.prototype.replaceChildren;
window.Element.prototype.replaceChildren = function (...args) {
    replaceChildrenCalls += 1;
    return originalReplaceChildren.apply(this, args);
};

await import('../../src/js/ui/bounded-list.js');
const BoundedList = window.BoundedList;
assert.ok(BoundedList, 'bounded-list helper is installed');

const ESTIMATE = 44;
const BUFFER = 20;
const MAX = BoundedList.MAX_MOUNTED_ROWS;

function makeItems(count) {
    return Array.from({ length: count }, (_, i) => ({
        id: `k-${i}`,
        label: `row ${i}`,
    }));
}

/**
 * Mount a windowed list with instrumented getKey/createItem counters.
 * `clientHeight` is fixed so window maths is deterministic.
 */
function mount(count, counters) {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true });
    document.body.appendChild(container);

    const items = makeItems(count);
    const result = BoundedList.render(container, items, {
        estimate: ESTIMATE,
        buffer: BUFFER,
        maxMounted: MAX,
        getKey: (item) => { counters.getKey += 1; return item.id; },
        createItem: (item) => {
            counters.createItem += 1;
            const row = document.createElement('div');
            row.className = 'test-row';
            row.textContent = item.label;
            return row;
        },
    });
    assert.equal(result.windowed, true, 'the list is windowed');
    return container;
}

const flushScroll = () => Promise.resolve();

test('idle scroll frames do no keyed work and no DOM replacement', async (t) => {
    const counters = { getKey: 0, createItem: 0 };
    const container = mount(5000, counters);
    const state = container.__boundedList;

    // "Before": the old listener rebuilt the window on every frame. Reproduce
    // that path directly so the regression compares like-for-like work.
    counters.getKey = 0;
    replaceChildrenCalls = 0;
    container.scrollTop = 1000;
    const beforeStart = performance.now();
    for (let i = 0; i < 40; i += 1) {
        BoundedList._build(state, BoundedList.measure(container));
    }
    const beforeGetKeys = counters.getKey;
    const beforeReplaces = replaceChildrenCalls;
    const beforeMs = performance.now() - beforeStart;

    // "After": real scroll events inside a single row band (1000..1004px,
    // estimate 44 => one band). The slice must not move at all.
    counters.getKey = 0;
    replaceChildrenCalls = 0;
    container.scrollTop = 1000;
    const afterStart = performance.now();
    for (let i = 0; i < 40; i += 1) {
        container.scrollTop = 1000 + (i % 5);
        container.dispatchEvent(new window.Event('scroll'));
        await flushScroll();
    }
    const afterMs = performance.now() - afterStart;
    const afterGetKeys = counters.getKey;
    const afterReplaces = replaceChildrenCalls;

    t.diagnostic(`before: ${beforeGetKeys} getKey / ${beforeReplaces} replaceChildren / ${beforeMs.toFixed(2)}ms`);
    t.diagnostic(`after:  ${afterGetKeys} getKey / ${afterReplaces} replaceChildren / ${afterMs.toFixed(2)}ms`);

    // The old path re-scanned the whole window on every one of the 40 frames.
    assert.ok(beforeGetKeys >= 40 * MAX * 0.4,
        `before did full-window key work per frame (got ${beforeGetKeys})`);
    assert.equal(beforeReplaces, 40, 'before replaced the DOM subtree every frame');

    // The new path short-circuits: the first event establishes the band, the
    // remaining 39 do zero key scans and zero DOM writes.
    assert.ok(afterGetKeys <= MAX,
        `idle frames scan at most one window of keys total (got ${afterGetKeys})`);
    assert.ok(afterReplaces <= 1,
        `idle frames replace the DOM at most once (got ${afterReplaces})`);
    assert.ok(afterGetKeys < beforeGetKeys * 0.05,
        'after does strictly less key work than the old per-frame rebuild');
});

test('a real slice swap costs O(window) keys regardless of list length', (t) => {
    const keyCounts = [];
    for (const count of [1000, 10000, 100000]) {
        const counters = { getKey: 0, createItem: 0 };
        const container = mount(count, counters);

        // Jump deep into the list: the slice moves, so the swap rebuilds the
        // window. Count the key work for that one swap.
        counters.getKey = 0;
        replaceChildrenCalls = 0;
        container.scrollTop = (count >> 1) * ESTIMATE;
        const result = BoundedList.update(container);
        assert.equal(result.changed, true, 'the slice moved');
        keyCounts.push(counters.getKey);
        t.diagnostic(`n=${count}: ${counters.getKey} getKey calls for one swap`);

        assert.ok(counters.getKey <= MAX,
            `one swap scans at most maxMounted keys (n=${count}, got ${counters.getKey})`);
        assert.equal(replaceChildrenCalls, 1, 'one DOM replacement for the swap');
    }

    // O(window): the count for 100k items is not materially larger than for 1k.
    assert.ok(Math.max(...keyCounts) <= Math.min(...keyCounts) + BUFFER,
        `per-swap key work is bounded by the window, not the list (${keyCounts.join(', ')})`);
});

test('keyed reconciliation survives the scroll-path change', async () => {
    const counters = { getKey: 0, createItem: 0 };
    const container = mount(2000, counters);
    const firstId = container.querySelector('.test-row').dataset.boundedKey;

    // A key that stays in both windows keeps its exact node (and listeners).
    const survivorKey = 'k-20';
    const findSurvivor = () => [...container.querySelectorAll('.test-row')]
        .find((row) => row.dataset.boundedKey === survivorKey);
    const survivorBefore = findSurvivor();
    assert.ok(survivorBefore, 'survivor key is mounted initially');

    let clicks = 0;
    survivorBefore.addEventListener('click', () => { clicks += 1; });

    // Move ~30 rows so the head changes but index 20 stays inside the buffer.
    container.scrollTop = 30 * ESTIMATE;
    container.dispatchEvent(new window.Event('scroll'));
    await flushScroll();

    const rows = [...container.querySelectorAll('.test-row')];
    assert.ok(rows.length > 0 && rows.length <= MAX, 'mounted rows stay bounded');
    assert.notEqual(rows[0].dataset.boundedKey, firstId, 'a different slice mounted');
    assert.ok(findSurvivor() === survivorBefore, 'surviving key kept its exact node');
    survivorBefore.click();
    assert.equal(clicks, 1, 'surviving node kept its listener');

    const keys = rows.map((r) => r.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key mounted twice');
    const indices = rows.map((r) => Number(r.dataset.boundedIndex));
    assert.deepEqual(indices, [...indices].sort((a, b) => a - b), 'rows stay in index order');
    assert.ok(container.querySelector('.bounded-list-spacer-top'));
    assert.ok(container.querySelector('.bounded-list-spacer-bottom'));
    assert.equal(container.scrollTop, 30 * ESTIMATE, 'scroll position restored after swap');
});

test('update() reports changed:false for viewports that have not moved', () => {
    const counters = { getKey: 0, createItem: 0 };
    const container = mount(5000, counters);
    counters.getKey = 0;
    replaceChildrenCalls = 0;

    const unchanged = BoundedList.update(container);
    assert.equal(unchanged.changed, false, 'no swap reported');
    assert.equal(counters.getKey, 0, 'no keys scanned');
    assert.equal(replaceChildrenCalls, 0, 'no DOM work');

    // Non-windowed containers are a no-op too.
    const small = document.createElement('div');
    BoundedList.render(small, makeItems(3), {
        getKey: (item) => item.id,
        createItem: (item) => {
            const d = document.createElement('div');
            d.textContent = item.label;
            return d;
        },
    });
    assert.deepEqual(BoundedList.update(small), { changed: false });
});

test('selection change scrolls the selected index into view (block: nearest)', () => {
    const counters = { getKey: 0, createItem: 0 };
    const container = mount(5000, counters);
    const EST = 44;
    const VIEW = 600;
    const geometry = { totalCount: 5000, estimate: EST, buffer: BUFFER, maxMounted: MAX };

    // Pure scalar math (no DOM deep-diff): a row below the fold is revealed by
    // the smallest scroll that puts its bottom at the viewport bottom.
    assert.equal(
        BoundedList.computeScrollForIndex(100, { scrollTop: 0, clientHeight: VIEW }, geometry),
        (100 + 1) * EST - VIEW,
        'row 100 is scrolled just into view',
    );
    assert.equal(
        BoundedList.computeScrollForIndex(2, { scrollTop: 0, clientHeight: VIEW }, geometry),
        0,
        'an already-visible row needs no scroll',
    );
    assert.equal(
        BoundedList.computeScrollForIndex(1, { scrollTop: 2000, clientHeight: VIEW }, geometry),
        EST,
        'a row above the viewport aligns its top',
    );

    const mountedProto = Object.getPrototypeOf(container.querySelector('.test-row'));
    const original = mountedProto.scrollIntoView;
    const calls = [];
    mountedProto.scrollIntoView = function (arg) { calls.push({ node: this, arg }); };
    try {
        container.scrollTop = 0;
        BoundedList.update(container);
        calls.length = 0;
        const appliedVisible = BoundedList.scrollIndexIntoView(container, 1);
        assert.equal(calls.length, 1, 'mounted selected row gets a native scroll-into-view call');
        assert.deepEqual(calls[0].arg, { block: 'nearest' });
        assert.equal(Number(calls[0].node.dataset.boundedIndex), 1);
        assert.equal(appliedVisible, 0, 'no scrollTop change while the row is visible');

        const appliedWindowed = BoundedList.scrollIndexIntoView(container, 100);
        assert.equal(appliedWindowed, (100 + 1) * EST - VIEW);
        assert.equal(container.scrollTop, appliedWindowed,
            'a windowed selection scrolls the container so the next swap mounts it');
    } finally {
        mountedProto.scrollIntoView = original;
    }
});

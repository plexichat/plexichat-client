// Consolidated performance regression guards for the launcher.
// These pin the two invariants the deep perf work introduced: a large grid
// mounts a bounded number of DOM nodes regardless of list size, and a burst of
// search keystrokes collapses to one request with prompt cancellation of stale
// work. They are intentionally behavioural so future refactors cannot silently
// reintroduce the linear-DOM or typing-jank regressions.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const { mountVirtualList, computeWindow } = await import('../../src/js/suite/launcher/virtual-grid.js');
const { createBoundedQueue, observeLazyThumbnail } = await import('../../src/js/suite/launcher/lazy-media.js');
const { createSearchController } = await import('../../src/js/suite/launcher/search-controller.js');
const { createMetadataCache } = await import('../../src/js/suite/launcher/metadata-cache.js');

function dom() {
    const window = new Window();
    globalThis.document = window.document;
    globalThis.window = window;
    return window;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function countNodes(el) {
    let n = 1;
    for (const _child of el.querySelectorAll('*')) { n += 1; void _child; }
    return n;
}

// ---------------------------------------------------------------------------
// DOM node count regression
// ---------------------------------------------------------------------------

test('REGRESSION: a 10k-item grid mounts a bounded number of DOM nodes', () => {
    dom();
    const listSize = 10_000;
    const viewport = document.createElement('div');
    document.body.appendChild(viewport);
    const items = Array.from({ length: listSize }, (_, i) => ({ id: i }));

    const handle = mountVirtualList(viewport, items, (item) => {
        const card = document.createElement('article');
        card.className = 'perf-card';
        const title = document.createElement('strong');
        const meta = document.createElement('span');
        title.textContent = `Item ${item.id}`;
        meta.textContent = 'metadata';
        card.append(title, meta);
        return card;
    }, { rowHeight: 100, viewportHeight: 500, maxNodes: 60, overscan: 2 });

    const nodes = countNodes(viewport);
    // A naive full render would mount 10k cards * 3 nodes = 30,000+ nodes.
    assert.ok(nodes < 250, `mounted ${nodes} DOM nodes for ${listSize} items`);
    assert.ok(handle.mountedCount <= 60);
    assert.equal(viewport.querySelectorAll('.perf-card').length, handle.mountedCount);

    // Spacers preserve the full scroll height of the unmounted rows.
    const win = computeWindow({ itemCount: listSize, rowHeight: 100, viewportHeight: 500, maxNodes: 60, overscan: 2 });
    const top = Number.parseInt(viewport.querySelector('.plexisuite-virtual-spacer-top').style.height, 10) || 0;
    const bottom = Number.parseInt(viewport.querySelector('.plexisuite-virtual-spacer-bottom').style.height, 10) || 0;
    assert.equal(top, win.topPad);
    assert.equal(bottom, win.bottomPad);
    assert.equal(top + bottom, (win.totalRows - (win.endRow - win.startRow)) * 100);
    handle.destroy();
});

test('REGRESSION: off-screen thumbnails never redeem URLs and decodes stay bounded', async () => {
    dom();
    const callbacks = [];
    class FakeObserver {
        constructor(cb) { callbacks.push(cb); }
        observe() {}
        disconnect() {}
    }
    const queue = createBoundedQueue(4);
    let active = 0;
    let peak = 0;
    let resolved = 0;
    const thumbs = [];
    for (let i = 0; i < 200; i += 1) {
        const thumb = document.createElement('div');
        thumb.appendChild(document.createElement('img'));
        document.body.appendChild(thumb);
        observeLazyThumbnail(thumb, i, async () => {
            resolved += 1;
            active += 1;
            peak = Math.max(peak, active);
            await wait(2);
            active -= 1;
            return `/thumb/${i}.png`;
        }, { Observer: FakeObserver, queue, decode: false });
        thumbs.push(thumb);
    }

    assert.equal(resolved, 0, 'no URLs redeemed while every card is off-screen');
    // Reveal everything at once: all work is queued but runs at bounded concurrency.
    for (const cb of callbacks) cb([{ isIntersecting: true }]);
    const deadline = Date.now() + 3000;
    while (resolved < 200 && Date.now() < deadline) await wait(10);
    assert.equal(resolved, 200, 'every revealed card eventually resolves');
    assert.ok(peak <= 4, `decode concurrency peaked at ${peak}`);
});

// ---------------------------------------------------------------------------
// Search responsiveness regression
// ---------------------------------------------------------------------------

test('REGRESSION: a typing burst collapses to one search and cancels stale work', async () => {
    const controller = createSearchController({ debounceMs: 40 });
    let networkCalls = 0;
    const applied = [];
    const settleTimes = [];

    async function typeAndSearch(ch) {
        const started = Date.now();
        const outcome = await controller.run(async ({ signal }) => {
            networkCalls += 1;
            await wait(120);
            if (signal.aborted) return { aborted: true };
            return { query: ch };
        });
        settleTimes.push(Date.now() - started);
        if (outcome && !outcome.cancelled && !outcome.aborted) applied.push(outcome.query);
        return outcome;
    }

    const pending = [];
    for (const ch of ['p', 'pl', 'ple', 'plex', 'plexa', 'plexic', 'plexicha', 'plexichat']) {
        pending.push(typeAndSearch(ch));
        await wait(8); // faster than the debounce window
    }
    const results = await Promise.all(pending);

    assert.equal(networkCalls, 1, `expected one request, got ${networkCalls}`);
    assert.deepEqual(applied, ['plexichat'], 'only the final query is applied');
    assert.ok(results.slice(0, -1).every((r) => r.cancelled), 'all superseded waits settle as cancelled');

    // Superseded keystrokes settle promptly (well before the 120ms fake request)
    // so the input handler is never waiting on stale network work.
    const stale = settleTimes.slice(0, -1);
    assert.ok(stale.every((t) => t < 120), `superseded waits took ${JSON.stringify(stale)}ms`);
    assert.equal(controller.inFlight, false);
});

test('REGRESSION: clearing the query aborts an in-flight search immediately', async () => {
    const controller = createSearchController({ debounceMs: 10 });
    let abortedSignal = null;
    const slow = controller.run(async ({ signal }) => {
        abortedSignal = signal;
        await wait(300);
        return { query: 'stale' };
    });
    await wait(30);
    assert.equal(controller.inFlight, true);
    controller.cancel();
    const outcome = await slow;
    assert.equal(outcome.cancelled, true);
    assert.equal(abortedSignal.aborted, true);
});

test('REGRESSION: metadata formatting stays bounded across many re-renders', () => {
    const cache = createMetadataCache(32);
    // A stable working set reuses formatted strings across repeated renders.
    for (let pass = 0; pass < 20; pass += 1) {
        for (let i = 0; i < 20; i += 1) {
            cache.get(`stash-meta:${i}`, `sig-${i}`, () => `row ${i} · text/plain · 20 B`);
        }
    }
    assert.equal(cache.stats.misses, 20, 'each item formatted once');
    assert.equal(cache.stats.hits, 380, 'subsequent renders reuse cached strings');
    assert.equal(cache.size, 20);

    // A large/churning key set still respects the hard bound.
    for (let i = 0; i < 500; i += 1) cache.get(`bulk:${i}`, 's', () => i);
    assert.equal(cache.size, 32, 'cache never exceeds its bound');
    assert.ok(cache.stats.evictions > 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    DEFAULT_MAX_NODES,
    computeWindow,
    computeScrollForIndex,
    mountVirtualList,
} = await import('../../src/js/suite/launcher/virtual-grid.js');

function dom() {
    const window = new Window();
    globalThis.document = window.document;
    globalThis.window = window;
    return window;
}

test('computeWindow caps the mounted slice and preserves scroll height', () => {
    const win = computeWindow({
        itemCount: 5000,
        columns: 1,
        rowHeight: 100,
        viewportHeight: 400,
        scrollTop: 0,
        overscan: 3,
        maxNodes: 40,
    });
    assert.ok(win.endIndex - win.startIndex <= 40, 'mounted slice never exceeds maxNodes');
    assert.equal(win.endIndex - win.startIndex, 10);
    assert.equal(win.topPad, 0);
    assert.ok(win.bottomPad > 0, 'bottom spacer holds the full list height open');
    assert.equal(win.totalRows, 5000);
});

test('computeWindow handles grid columns and clamps near the end', () => {
    const win = computeWindow({
        itemCount: 100,
        columns: 4,
        rowHeight: 120,
        viewportHeight: 480,
        scrollTop: 100000,
        overscan: 2,
        maxNodes: 60,
    });
    assert.equal(win.columns, 4);
    assert.ok(win.endIndex <= 100);
    assert.equal(win.endIndex, 100, 'scroll beyond the end clamps to the list size');
    assert.equal(win.bottomPad, 0);
    assert.ok((win.endIndex - win.startIndex) <= 60);
    assert.equal(computeWindow({ itemCount: 0 }).endIndex, 0);
});

test('mountVirtualList keeps DOM node count bounded for a huge list', () => {
    dom();
    const viewport = document.createElement('div');
    document.body.appendChild(viewport);
    const items = Array.from({ length: 5000 }, (_, i) => ({ id: i, title: `Item ${i}` }));
    const handle = mountVirtualList(viewport, items, (item) => {
        const el = document.createElement('article');
        el.className = 'card';
        el.textContent = item.title;
        return el;
    }, { rowHeight: 100, viewportHeight: 400, maxNodes: 40, overscan: 2 });

    assert.ok(handle.mountedCount <= 40, `mounted ${handle.mountedCount} nodes`);
    assert.equal(viewport.querySelectorAll('.card').length, handle.mountedCount);
    assert.equal(viewport.querySelectorAll('.plexisuite-virtual-spacer').length, 2);
    const firstWindow = viewport.querySelector('.card').textContent;
    assert.equal(firstWindow, 'Item 0');
    const topPad = viewport.querySelector('.plexisuite-virtual-spacer-top').style.height;
    assert.equal(topPad, '0px');
    handle.destroy();
    assert.equal(viewport.querySelectorAll('.card').length, 0);
});

test('mountVirtualList swaps windows on scroll while capping nodes', async () => {
    const window = dom();
    const viewport = document.createElement('div');
    document.body.appendChild(viewport);
    const items = Array.from({ length: 2000 }, (_, i) => `Item ${i}`);
    let scrollTop = 0;
    const handle = mountVirtualList(viewport, items, (item) => {
        const el = document.createElement('div');
        el.textContent = item;
        return el;
    }, {
        rowHeight: 100,
        viewportHeight: 400,
        maxNodes: 30,
        overscan: 1,
        getScrollTop: () => scrollTop,
        scrollTarget: viewport,
    });

    const first = viewport.querySelector('div div')?.textContent;
    scrollTop = 199600; // 2000 rows * 100px - 400px viewport
    handle.refresh();
    const nodes = viewport.querySelectorAll('.plexisuite-virtual-content > div');
    assert.ok(nodes.length <= 30);
    assert.notEqual(nodes[0].textContent, first, 'scrolled window shows different items');
    assert.equal(nodes[nodes.length - 1].textContent, 'Item 1999', 'end of list is reachable');
    assert.ok(handle.window.topPad > 0);
    handle.destroy();
});

test('selection change scrolls the selected index into view (block: nearest)', () => {
    const base = { itemCount: 2000, columns: 1, rowHeight: 100, viewportHeight: 400 };
    // Pure scalar row math: no DOM deep-diff.
    assert.equal(computeScrollForIndex({ ...base, index: 50, scrollTop: 0 }), 5100 - 400);
    assert.equal(computeScrollForIndex({ ...base, index: 2, scrollTop: 0 }), 0);
    assert.equal(computeScrollForIndex({ ...base, index: 1, scrollTop: 2000 }), 100);

    const win = dom();
    const viewport = document.createElement('div');
    document.body.appendChild(viewport);
    const items = Array.from({ length: 2000 }, (_, i) => `Item ${i}`);
    let scrollTop = 0;
    const setCalls = [];
    const handle = mountVirtualList(viewport, items, (item) => {
        const el = document.createElement('div');
        el.textContent = item;
        return el;
    }, {
        rowHeight: 100,
        viewportHeight: 400,
        maxNodes: 30,
        overscan: 1,
        getScrollTop: () => scrollTop,
        setScrollTop: (v) => { setCalls.push(v); scrollTop = v; },
        scrollTarget: viewport,
    });

    const nativeCalls = [];
    const proto = Object.getPrototypeOf(viewport.querySelector('.plexisuite-virtual-content > div'));
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function (arg) { nativeCalls.push({ node: this, arg }); };
    try {
        const mountedTop = handle.scrollIndexIntoView(1);
        assert.equal(mountedTop, 0, 'an already-visible row needs no scroll');
        assert.equal(nativeCalls.length, 1, 'mounted selected row uses native scroll-into-view');
        assert.deepEqual(nativeCalls[0].arg, { block: 'nearest' });
        assert.equal(nativeCalls[0].node.textContent, 'Item 1');

        const windowedTop = handle.scrollIndexIntoView(50);
        assert.equal(windowedTop, 5100 - 400, 'windowed row scroll is computed from its index');
        assert.equal(setCalls[setCalls.length - 1], windowedTop,
            'the scroll setter receives the computed nearest scroll');
        assert.equal(scrollTop, windowedTop);
    } finally {
        proto.scrollIntoView = original;
        handle.destroy();
    }
    assert.ok(win.document.body.contains(viewport));
});

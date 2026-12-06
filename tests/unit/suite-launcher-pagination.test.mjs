import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    DEFAULT_PAGE_SIZE,
    attachInfiniteScroll,
    createScrollSentinel,
    paginate,
    renderPagination,
} = await import('../../src/js/suite/launcher/pagination.js');

test('paginate slices, clamps and reports counts', () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const first = paginate(items, 0, 24);
    assert.equal(first.items.length, DEFAULT_PAGE_SIZE);
    assert.equal(first.pageCount, 3);
    assert.equal(first.start, 0);
    assert.equal(first.end, 24);
    const last = paginate(items, 99, 24);
    assert.equal(last.page, 2);
    assert.deepEqual(last.items, [48, 49]);
    assert.equal(paginate([], 0, 24).pageCount, 1);
    assert.equal(paginate(null).total, 0);
});

test('renderPagination reports page changes and honors bounds', () => {
    const window = new Window();
    globalThis.document = window.document;
    const seen = [];
    const nav = renderPagination({ page: 1, pageCount: 3, onPage: (p) => seen.push(p) });
    const label = nav.querySelector('.plexisuite-page-label');
    assert.match(label.textContent, /Page 2 of 3/);
    assert.equal(label.getAttribute('aria-current'), 'page');
    nav.querySelector('[data-page="2"]').click();
    nav.querySelector('[data-page="0"]').click();
    assert.deepEqual(seen, [2, 0]);

    const first = renderPagination({ page: 0, pageCount: 1 });
    assert.equal(first.querySelector('[data-page="-1"]').disabled, true);
    assert.equal(first.querySelector('[data-page="1"]').disabled, true);
});

test('infinite scroll observes a sentinel and can be detached', () => {
    const window = new Window();
    globalThis.document = window.document;
    let callback;
    let observed = 0;
    let disconnected = 0;
    class FakeObserver {
        constructor(cb) { callback = cb; }
        observe() { observed += 1; }
        disconnect() { disconnected += 1; }
    }
    const sentinel = createScrollSentinel();
    let loaded = 0;
    const cleanup = attachInfiniteScroll(sentinel, () => { loaded += 1; }, { Observer: FakeObserver });
    assert.equal(observed, 1);
    callback([{ isIntersecting: true }]);
    callback([{ isIntersecting: false }]);
    assert.equal(loaded, 1);
    cleanup();
    assert.equal(disconnected, 1);
});

test('without IntersectionObserver the sentinel is clickable', () => {
    const window = new Window();
    globalThis.document = window.document;
    const sentinel = createScrollSentinel();
    let loaded = 0;
    const cleanup = attachInfiniteScroll(sentinel, () => { loaded += 1; }, { Observer: null });
    assert.equal(sentinel.classList.contains('is-clickable'), true);
    sentinel.click();
    assert.equal(loaded, 1);
    cleanup();
    sentinel.click();
    assert.equal(loaded, 1);
});

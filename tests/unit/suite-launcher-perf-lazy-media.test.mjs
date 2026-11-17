import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    DEFAULT_MAX_CONCURRENT_DECODES,
    createBoundedQueue,
    observeLazyThumbnail,
} = await import('../../src/js/suite/launcher/lazy-media.js');

function dom() {
    const window = new Window();
    globalThis.document = window.document;
    return window;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('bounded queue never runs more than the limit concurrently', async () => {
    const queue = createBoundedQueue(3);
    let active = 0;
    let peak = 0;
    let openGate;
    const gate = new Promise((resolve) => { openGate = resolve; });
    const task = (n) => async () => {
        active += 1;
        peak = Math.max(peak, active);
        await gate;
        active -= 1;
        return n;
    };

    const promises = Array.from({ length: 10 }, (_, i) => queue.add(task(i)));
    await flush();
    assert.equal(queue.active, 3);
    assert.equal(queue.pending, 7);
    openGate();
    await Promise.all(promises);
    assert.equal(peak, 3, 'concurrency never exceeded the limit');
    assert.equal(queue.active, 0);
    assert.equal(queue.pending, 0);
});

test('queue is FIFO and isolates synchronous throws', async () => {
    const queue = createBoundedQueue(1);
    const order = [];
    const first = queue.add(() => { order.push('a'); return 1; });
    const second = queue.add(() => { throw new Error('boom'); });
    const third = queue.add(() => { order.push('c'); return 3; });
    assert.equal(await first, 1);
    await assert.rejects(second, /boom/);
    assert.equal(await third, 3);
    assert.deepEqual(order, ['a', 'c']);
    await flush();
    assert.equal(queue.active, 0);
});

test('thumbnail resolution is deferred until the card intersects', async () => {
    const window = dom();
    const thumb = window.document.createElement('div');
    const img = window.document.createElement('img');
    thumb.appendChild(img);
    window.document.body.appendChild(thumb);
    let callback;
    class FakeObserver {
        constructor(cb) { callback = cb; }
        observe() {}
        disconnect() {}
    }
    let resolved = 0;
    const queue = createBoundedQueue(2);
    observeLazyThumbnail(thumb, 'item-1', () => { resolved += 1; return Promise.resolve('/thumb.png'); }, {
        Observer: FakeObserver,
        queue,
        decode: false,
    });
    assert.equal(resolved, 0, 'no ticket redeemed while off-screen');
    assert.equal(thumb.classList.contains('is-pending'), false);

    callback([{ isIntersecting: false }]);
    assert.equal(resolved, 0, 'non-intersecting entries do nothing');

    callback([{ isIntersecting: true }]);
    assert.equal(thumb.classList.contains('is-pending'), true);
    await flush();
    assert.equal(resolved, 1, 'ticket redeemed once on intersect');
    assert.equal(img.getAttribute('src'), '/thumb.png');
    assert.equal(thumb.classList.contains('is-loaded'), true);
});

test('cleanup cancels a pending lazy load and an observer is optional', async () => {
    dom();
    let resolved = 0;
    const thumb = document.createElement('div');
    thumb.appendChild(document.createElement('img'));
    document.body.appendChild(thumb);
    const queue = createBoundedQueue(2);
    const cleanup = observeLazyThumbnail(thumb, 7, () => { resolved += 1; return Promise.resolve('/x'); }, {
        Observer: null,
        queue,
        decode: false,
    });
    cleanup();
    await flush();
    assert.equal(resolved, 0, 'cancelled before the queued task started');

    assert.ok(DEFAULT_MAX_CONCURRENT_DECODES >= 1);
});

test('lazy thumbnails refuse unsafe media URLs', async () => {
    dom();
    const thumb = document.createElement('div');
    const img = document.createElement('img');
    thumb.appendChild(img);
    document.body.appendChild(thumb);
    let callback;
    class FakeObserver { constructor(cb) { callback = cb; } observe() {} disconnect() {} }
    const queue = createBoundedQueue(2);
    observeLazyThumbnail(thumb, 'item-x', () => Promise.resolve('javascript:alert(1)'), {
        Observer: FakeObserver,
        queue,
        decode: false,
    });
    callback([{ isIntersecting: true }]);
    await flush();
    assert.equal(img.getAttribute('src'), null, 'javascript: URL never reaches the media element');
    assert.equal(thumb.classList.contains('is-loaded'), false);
});

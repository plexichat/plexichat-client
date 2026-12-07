// Regression: restoring a channel's saved scroll offset with a finite number
// must stop any bottom-follow work left over from an earlier scrollToBottom(true).
// The numeric branch promises "No bottom-stick ... restoring a position above
// the bottom must not be dragged back down", but it never cleared the
// pending doScroll timers (100ms / 500ms) or the live ResizeObserver scheduled
// by a prior force call. A rapid channel switch (open a channel, switch away
// and back within 500ms) therefore had its restored offset overwritten by the
// stale bottom-stick callback and snapped to the bottom.
//
// Plain-object DOM stub, scalar/attribute assertions only: no happy-dom, no
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const container = { scrollTop: 0, scrollHeight: 5000, clientHeight: 500 };
const list = { closest: () => container, parentElement: container };
globalThis.window = {};
globalThis.document = { getElementById: (id) => (id === 'messages-list' ? list : null) };
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.ResizeObserver = class {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() { this.disconnected = true; }
};

// Capture timers so the test can fire/cancel them synchronously. The real
// globals are restored before the test returns so node:test internals are
// never affected.
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const timers = [];
globalThis.setTimeout = (fn, ms) => {
    const handle = { fn, ms, cancelled: false };
    timers.push(handle);
    return handle;
};
globalThis.clearTimeout = (handle) => {
    if (handle && typeof handle === 'object') handle.cancelled = true;
};

await import('../../src/js/modules/messages/message-scroller.js');
const Scroller = globalThis.window.MessageScroller;

test('a numeric restore cancels pending bottom-stick timers and the observer', () => {
    try {
        // An earlier "jump to present" starts bottom-follow work: a
        // ResizeObserver plus delayed doScroll callbacks at 100ms and 500ms.
        Scroller.scrollToBottom(true);
        assert.equal(
            timers.filter((t) => t.ms === 100 || t.ms === 500).length >= 2,
            true,
            'force scroll scheduled its delayed bottom-stick callbacks',
        );
        assert.equal(container._scrollResizeObserver !== null && container._scrollResizeObserver !== undefined, true,
            'force scroll installed a bottom-stick observer');

        // Now a channel switch restores a saved offset above the bottom.
        Scroller.scrollToBottom(640);
        assert.equal(container.scrollTop === 640, true, 'the saved offset is applied');

        // Any still-live bottom-stick callback would drag the reader back to
        // the bottom (scrollHeight), losing the saved place.
        for (const timer of timers) {
            if (!timer.cancelled) timer.fn();
        }
        assert.equal(
            container.scrollTop === 640,
            true,
            'no pending bottom-stick work overrides the restored offset',
        );
    } finally {
        globalThis.setTimeout = realSetTimeout;
        globalThis.clearTimeout = realClearTimeout;
    }
});

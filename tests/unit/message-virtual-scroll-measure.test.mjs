// Perf regression: MessageVirtualList.updateFromList used to call measure()
// twice on every real window swap -- once to compute the next [start,end) slice
// and again to feed renderWindow(). measure() reads scrollTop and clientHeight,
// both layout reads, and both calls happened before any DOM write so the values
// were identical. The second measurement is redundant layout thrashing.
//
// The generic BoundedList already avoids this by threading its one computed
// viewport into _build(); this test brings MessageVirtualList in line.
//
// Assertions are deterministic operation counts (measure calls / clientHeight
// reads), never wall-clock time. Every assertion is boolean by design.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/modules/messages/message-virtual-list.js');
const VirtualList = window.MessageVirtualList;
assert.ok(VirtualList, 'MessageVirtualList is installed');

const ESTIMATE = 80;
const BUFFER = 20;
const TOTAL = 5000;
const VIEWPORT_HEIGHT = 600;

function makeMessages(count) {
    return Array.from({ length: count }, (_, i) => ({ id: `m-${i}`, content: `msg ${i}` }));
}

function createRow(message) {
    const el = document.createElement('div');
    el.className = 'message';
    el.dataset.messageId = message.id;
    return el;
}

/**
 * A container whose clientHeight getter counts reads (layout-read proxy) and
 * whose scrollTop is backed by a plain value so restores are not counted.
 */
function makeInstrumentedContainer(clientHeight, reads) {
    const container = document.createElement('div');
    container.className = 'messages-container';
    let top = 0;
    Object.defineProperty(container, 'clientHeight', {
        configurable: true,
        get() { reads.clientHeight += 1; return clientHeight; },
    });
    Object.defineProperty(container, 'scrollTop', {
        configurable: true,
        get() { return top; },
        set(value) { top = Math.max(0, Number(value) || 0); },
    });
    return container;
}

/** Mount a connected, window-rendered list and return it with its container. */
function mount(reads) {
    document.body.innerHTML = '';
    const container = makeInstrumentedContainer(VIEWPORT_HEIGHT, reads);
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);

    VirtualList.renderWindow(
        list,
        makeMessages(TOTAL),
        createRow,
        { scrollTop: 0, clientHeight: VIEWPORT_HEIGHT },
        { estimate: ESTIMATE, buffer: BUFFER, container },
    );
    return { container, list };
}

/** Count calls to measure() without changing what it returns. */
function spyOnMeasure(counters) {
    const real = VirtualList.measure.bind(VirtualList);
    VirtualList.measure = (...args) => {
        counters.measure += 1;
        return real(...args);
    };
    return () => { VirtualList.measure = real; };
}

test('a real window swap performs exactly one measurement (no repeated clientHeight reads)', (t) => {
    const reads = { clientHeight: 0 };
    const counters = { measure: 0 };
    const { container, list } = mount(reads);
    const restore = spyOnMeasure(counters);

    try {
        // A distant jump guarantees the [start,end) slice moves -> real swap.
        reads.clientHeight = 0;
        counters.measure = 0;
        container.scrollTop = 900 * ESTIMATE;
        const result = VirtualList.updateFromList(list);
        assert.ok(result.changed === true, 'the scroll jump moved the slice');

        t.diagnostic(`one swap: ${counters.measure} measure() call(s), ${reads.clientHeight} clientHeight read(s)`);

        assert.ok(counters.measure === 1,
            `one measure() per swap, not two (got ${counters.measure})`);
        assert.ok(reads.clientHeight === 1,
            `one clientHeight read per swap (got ${reads.clientHeight})`);

        // Correctness survived the change: slice, pads and scroll restore intact.
        assert.ok(result.startIndex > 0, 'slice moved down the list');
        assert.ok(result.renderCount > 0 && result.renderCount <= VirtualList.MAX_MOUNTED_ROWS,
            'mounted rows remain bounded');
        assert.ok(container.scrollTop === 900 * ESTIMATE, 'scroll position restored after swap');
    } finally {
        restore();
    }
});

test('idle scroll frames measure once and never rebuild the window', (t) => {
    const reads = { clientHeight: 0 };
    const counters = { measure: 0 };
    const { container, list } = mount(reads);
    const restore = spyOnMeasure(counters);

    try {
        // First settle into the target band: an initial render starts at row 0,
        // so jumping to the 100th band is itself one real swap. Do it before
        // counting so the measured frames are all genuinely idle.
        container.scrollTop = 100 * ESTIMATE;
        VirtualList.updateFromList(list);

        // Stay inside a single row band (one ESTIMATE tall) -> slice never moves.
        reads.clientHeight = 0;
        counters.measure = 0;
        let changedCount = 0;
        for (let i = 0; i < 25; i += 1) {
            container.scrollTop = 100 * ESTIMATE + (i % 5);
            if (VirtualList.updateFromList(list).changed) changedCount += 1;
        }

        t.diagnostic(`25 idle frames: ${counters.measure} measure() call(s), ${changedCount} swap(s)`);

        assert.ok(changedCount === 0, 'no window swap across idle frames');
        assert.ok(counters.measure === 25,
            `exactly one measurement per idle frame (got ${counters.measure})`);
        assert.ok(reads.clientHeight === 25,
            `one clientHeight read per idle frame (got ${reads.clientHeight})`);
    } finally {
        restore();
    }
});

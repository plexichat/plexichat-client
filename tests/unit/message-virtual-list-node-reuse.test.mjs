// Perf regression: a scroll-driven window swap rebuilt every mounted row.
// Shifting the virtual window by one message replaced the whole slice (~48 DOM
// subtrees in a 600px viewport) although all but one row were unchanged.
// renderWindow now reuses surviving rows on the scroll path (keyed by message
// id, keeping the exact node and its listeners); only rows entering the window
// are built. Assertions are deterministic operation counts, never wall-clock
// time.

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

let createCalls = 0;
function createRow(message) {
    createCalls += 1;
    const el = document.createElement('div');
    el.className = 'message';
    el.dataset.messageId = message.id;
    return el;
}

function makeContainer() {
    const container = document.createElement('div');
    container.className = 'messages-container';
    let top = 0;
    Object.defineProperty(container, 'clientHeight', {
        configurable: true,
        get() { return VIEWPORT_HEIGHT; },
    });
    Object.defineProperty(container, 'scrollTop', {
        configurable: true,
        get() { return top; },
        set(value) { top = Math.max(0, Number(value) || 0); },
    });
    return container;
}

function mount(scrollTop = 0) {
    document.body.innerHTML = '';
    const container = makeContainer();
    container.scrollTop = scrollTop;
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    createCalls = 0;
    const messages = makeMessages(TOTAL);
    VirtualList.renderWindow(
        list,
        messages,
        createRow,
        { scrollTop, clientHeight: VIEWPORT_HEIGHT },
        { estimate: ESTIMATE, buffer: BUFFER, container },
    );
    return { container, list, messages };
}

test('a one-row swap builds only the row entering the window', (t) => {
    const { container, list } = mount(0);
    const initialRows = [...list.querySelectorAll('.message')];
    const initialBuilds = createCalls;
    assert.equal(initialBuilds, initialRows.length, 'every initial row is built exactly once');
    assert.ok(initialRows.length > 1);

    // A row deep inside the first window must survive the next swaps.
    const keeperId = 'm-10';
    const keeper = list.querySelector(`[data-message-id="${keeperId}"]`);
    assert.ok(keeper, 'keeper row is mounted');

    const steps = 10;
    let builds = 0;
    let reused = 0;
    let naiveBuilds = 0;
    for (let step = 1; step <= steps; step += 1) {
        createCalls = 0;
        container.scrollTop = step * ESTIMATE;
        const result = VirtualList.updateFromList(list);
        assert.equal(result.changed, true, `step ${step} moved the slice`);
        builds += createCalls;
        reused += result.reused;
        naiveBuilds += result.renderCount; // what a full rebuild would have built
        assert.ok(createCalls <= 1, `step ${step} built ${createCalls} rows, expected at most 1`);
        assert.equal(result.reused, result.renderCount - createCalls,
            `step ${step}: every mounted row but the new one was reused`);
        assert.equal(container.scrollTop, step * ESTIMATE, `step ${step} restored scroll`);
    }

    t.diagnostic(`10 one-row swaps: ${builds} row build(s), ${reused} reused (full rebuild would be ${naiveBuilds})`);
    assert.equal(builds, steps, 'exactly one new row per one-row shift');
    assert.ok(reused > builds * 10, 'the overlap is reused, not rebuilt');
    assert.ok(builds * 10 < naiveBuilds, 'far fewer builds than rebuilding each window');

    assert.ok(list.querySelector(`[data-message-id="${keeperId}"]`) === keeper,
        'a surviving row keeps its exact DOM node');

    const ids = [...list.querySelectorAll('.message')].map((row) => row.dataset.messageId);
    assert.equal(new Set(ids).size, ids.length, 'no row is mounted twice');
    const indices = ids.map((id) => Number(id.slice(2)));
    assert.ok(indices.every((value, i) => i === 0 || value === indices[i - 1] + 1),
        'mounted rows are a contiguous, ordered slice');
    const expected = VirtualList.computeWindow(
        TOTAL, { scrollTop: steps * ESTIMATE, clientHeight: VIEWPORT_HEIGHT },
        { estimate: ESTIMATE, buffer: BUFFER },
    );
    assert.equal(indices[0], expected.startIndex, 'the slice is anchored at the computed window start');
});

test('repaints rebuild rows instead of reusing stale content', () => {
    const { container, list, messages } = mount(0);
    assert.ok(list.querySelector('[data-message-id="m-0"]'));

    // A repaint may carry changed message content (edit, reaction, deletion).
    messages[0] = { id: 'm-0', content: 'edited' };
    createCalls = 0;
    const result = VirtualList.renderWindow(
        list,
        messages,
        createRow,
        { scrollTop: 0, clientHeight: VIEWPORT_HEIGHT },
        { estimate: ESTIMATE, buffer: BUFFER, container },
    );

    assert.equal(result.reused, 0, 'the repaint path never reuses by id');
    assert.equal(createCalls, result.renderCount, 'every row of the repaint is rebuilt');
});

// Perf/UX regression: long channels mount only the visible slice of rows, but
// the shared jump helper (pinned messages, search results, reply links,
// bookmarks, deep links, reminders, notifications) looked the target up with a
// plain querySelector. A jump to any message outside the mounted slice could
// therefore never succeed: it retried once and surfaced the not-found notice.
// MessageVirtualList.revealMessage() now rebuilds the window around the
// target before the jump gives up, and scrollToMessage() calls it only on a
// miss. Assertions are deterministic operation counts and node identity,
// never wall-clock time.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/modules/messages/message-virtual-list.js');
const { scrollToMessage } = await import('../../src/js/ui/markdown.js');
const VirtualList = window.MessageVirtualList;
assert.ok(VirtualList, 'MessageVirtualList is installed');

const ESTIMATE = 80;
const BUFFER = 20;
const TOTAL = 5000;
const VIEWPORT_HEIGHT = 600;

const messages = Array.from({ length: TOTAL }, (_, i) => ({ id: `m-${i}`, content: `msg ${i}` }));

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

/** Mount the channel parked at its live edge, like a reader in a long channel. */
function mountAtBottom() {
    document.body.innerHTML = '';
    const container = makeContainer();
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);

    container.scrollTop = (TOTAL - 1) * ESTIMATE;
    createCalls = 0;
    VirtualList.renderWindow(
        list,
        messages,
        createRow,
        VirtualList.measure(container),
        { estimate: ESTIMATE, buffer: BUFFER, container },
    );
    return { container, list, mounted: createCalls };
}

/** Run a jump while capturing (not firing) its 200ms render-settle retry. */
function jumpCapturingRetry(messageId) {
    let retryFn = null;
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms) => {
        if (ms === 200) { retryFn = fn; return 0; }
        return realSetTimeout(fn, ms);
    };
    try {
        scrollToMessage(messageId);
    } finally {
        globalThis.setTimeout = realSetTimeout;
    }
    return retryFn;
}

test('a jump to an older message reveals it in the mounted window instead of failing', () => {
    const { container, list, mounted } = mountAtBottom();
    const target = 'm-100';
    assert.equal(list.querySelector(`[data-message-id="${target}"]`), null,
        'the old message starts outside the mounted window');
    assert.ok(mounted < VirtualList.MAX_MOUNTED_ROWS, 'the mounted window is bounded');

    createCalls = 0;
    const retryFn = jumpCapturingRetry(target);

    assert.equal(retryFn, null, 'a landed jump schedules no retry');
    const row = list.querySelector(`[data-message-id="${target}"]`);
    assert.ok(row, 'the jump target is now mounted');
    assert.equal(document.activeElement === row, true, 'the jump target takes focus');
    assert.equal(row.getAttribute('tabindex'), '-1', 'the target is programmatically focusable');
    assert.equal(row.classList.contains('highlight'), true, 'the target is flash-highlighted');

    const context = list._virtual;
    assert.ok(context.window.startIndex <= 100 && 100 < context.window.endIndex,
        'the target index sits inside the rebuilt window');
    assert.equal(container.scrollTop, Math.max(0, 100 * ESTIMATE),
        'the viewport is anchored at the target row estimate');
    assert.ok(createCalls === context.window.renderCount,
        `only the new window is built (${createCalls} rows)`);
    assert.ok(createCalls <= VirtualList.MAX_MOUNTED_ROWS, 'the reveal stays bounded');
    assert.equal(
        parseFloat(list.querySelector('.virtual-spacer-top').style.height),
        context.window.startIndex * ESTIMATE,
        'the top spacer keeps the scroll footprint anchored',
    );
});

test('an id outside the loaded channel keeps the retry/not-found path and rebuilds nothing', () => {
    const { container } = mountAtBottom();
    const before = container.scrollTop;

    createCalls = 0;
    const retryFn = jumpCapturingRetry('not-loaded');
    assert.equal(typeof retryFn, 'function', 'a miss still schedules the 200ms retry');
    assert.equal(createCalls, 0, 'a miss does not rebuild the window');
    assert.equal(container.scrollTop, before, 'a miss leaves the scroll position alone');

    retryFn();
    assert.equal(document.getElementById('message-jump-notice') === null, false,
        'the visible not-found notice still appears on the final miss');
    assert.equal(createCalls, 0, 'the retry miss does not rebuild the window either');
});

test('revealMessage reuses the rows that survive a nearby window move', () => {
    const { container, list } = mountAtBottom();
    const keeperId = `m-${TOTAL - 10}`;
    const keeper = list.querySelector(`[data-message-id="${keeperId}"]`);
    assert.ok(keeper, 'a row from the mounted window is tracked');

    createCalls = 0;
    const result = VirtualList.revealMessage(list, `m-${TOTAL - 30}`);

    assert.ok(result, 'a loaded id is revealed');
    assert.equal(result.index, TOTAL - 30, 'the resolved index is returned');
    assert.ok(result.reused > 0, 'overlapping rows are reused, not rebuilt');
    assert.ok(createCalls === result.renderCount - result.reused,
        'only the rows entering the window are built');
        assert.equal(list.querySelector(`[data-message-id="${keeperId}"]`) === keeper, true, 'a surviving row keeps its exact DOM node');
    assert.equal(container.scrollTop, (TOTAL - 30) * ESTIMATE,
        'the viewport is anchored at the revealed row');
});

test('revealMessage declines non-windowed lists and unknown ids', () => {
    const plain = document.createElement('div');
    assert.equal(VirtualList.revealMessage(plain, 'm-1'), null, 'no virtual context, no reveal');

    const { list } = mountAtBottom();
    assert.equal(VirtualList.revealMessage(list, 'nope'), null, 'unknown id is not revealed');
    assert.equal(VirtualList.revealMessage(list, null), null, 'missing id is not revealed');
});

// Perf regression for the pinned-messages modal. The modal used to build one DOM
// row per pinned message, so a channel with a long pin history could create tens
// of thousands of nodes in one synchronous render. This suite measures the
// naive full-render node count against the windowed list and pins the bound.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = window.MessageActions;
const { computePinnedWindow, createPinnedRow } = MessageActions;

const nodeCount = (root) => root.querySelectorAll('*').length;
const rowCount = (root) => root.querySelectorAll('.pinned-message').length;

function makePins(count) {
    return Array.from({ length: count }, (_, i) => ({
        id: `pin-${i}`,
        author_username: `author-${i}`,
        content: `pinned body ${i}`,
        created_at: Date.now() + i,
    }));
}

function open(pins, scrollTop = 0) {
    document.body.innerHTML = '';
    MessageActions.showPinnedMessagesModal(pins);
    const list = document.getElementById('pinned-messages-list');
    list.scrollTop = scrollTop;
    return { list, modal: document.getElementById('pinned-messages-modal') };
}

function naiveFullRenderNodeCount(pins) {
    const host = document.createElement('div');
    for (const pin of pins) host.appendChild(createPinnedRow(pin));
    return nodeCount(host);
}

test('computePinnedWindow keeps the slice bounded and clamps to the list', () => {
    const w = computePinnedWindow(1000, { scrollTop: 6000, clientHeight: 400 });
    assert.ok(w.endIndex - w.startIndex < 30, `bounded slice (got ${w.renderCount})`);
    assert.equal(w.padTop, w.startIndex * w.estimate);
    assert.equal(w.padBottom, (1000 - w.endIndex) * w.estimate);

    assert.equal(computePinnedWindow(1000, { scrollTop: 0, clientHeight: 400 }).startIndex, 0);
    assert.equal(computePinnedWindow(20).startIndex, 0, 'small lists never start past zero');
    assert.equal(computePinnedWindow(20).endIndex, 20, 'small lists render every row');
    assert.equal(computePinnedWindow(20).padTop, 0, 'small lists need no spacers');
    assert.equal(computePinnedWindow(1000, { scrollTop: 1e9 }).endIndex, 1000, 'never ends past the last pin');
});

test('a 1000-pin modal renders a small fraction of the naive DOM', () => {
    const pins = makePins(1000);
    const baseline = naiveFullRenderNodeCount(pins);
    const { list } = open(pins);

    const rows = rowCount(list);
    const nodes = nodeCount(list);
    assert.ok(rows > 0, 'some rows render');
    assert.ok(rows < 40, `only a window of rows renders (got ${rows})`);
    assert.ok(nodes < baseline * 0.1,
        `windowed DOM (${nodes} nodes) is a small fraction of the full render (${baseline})`);
    assert.equal(list.querySelectorAll('.pinned-spacer').length, 2, 'top + bottom spacers preserve height');
});

test('scrolling swaps the slice without growing the DOM and restores scrollTop', () => {
    const pins = makePins(1200);
    const baseline = naiveFullRenderNodeCount(pins);
    const { list } = open(pins);
    const firstId = list.querySelector('.pinned-message').dataset.messageId;

    const peaks = [];
    for (const top of [0, 12000, 48000, 120000]) {
        list.scrollTop = top;
        const update = MessageActions.updatePinnedWindow(list);
        if (top !== 0) assert.equal(update.changed, true, `slice moved at scrollTop ${top}`);
        peaks.push(rowCount(list));
        assert.ok(rowCount(list) < 40, `bounded rows at scrollTop ${top}`);
        assert.ok(nodeCount(list) < baseline * 0.1, `bounded nodes at scrollTop ${top}`);
        assert.equal(list.scrollTop, top, 'scroll position survives each swap');
    }
    assert.notEqual(list.querySelector('.pinned-message').dataset.messageId, firstId,
        'a different slice is visible after scrolling');
    assert.ok(Math.max(...peaks) < 40);
});

test('sub-row scroll inside the buffer does not rebuild the DOM', () => {
    const { list } = open(makePins(600));
    const before = list.querySelector('.pinned-message');
    list.scrollTop = 10;
    const update = MessageActions.updatePinnedWindow(list);
    assert.equal(update.changed, false, 'no swap for a tiny scroll move');
    assert.ok(list.querySelector('.pinned-message') === before, 'row identity is stable');
});

test('small pin sets keep the original full list behaviour', () => {
    const pins = makePins(5);
    const { list } = open(pins);
    assert.equal(rowCount(list), 5, 'every pin is present');
    assert.equal(list.querySelectorAll('.pinned-spacer').length, 0, 'no spacers for small lists');
    assert.match(list.querySelector('.pinned-content').textContent, /pinned body 0/);
});

test('windowed rows keep delegated unpin and jump behaviour', async () => {
    const pins = makePins(300);
    const { list, modal } = open(pins, 6000);
    const visibleId = list.querySelector('.pinned-message').dataset.messageId;

    const jumped = [];
    window.scrollToMessage = (id) => jumped.push(id);
    list.querySelector('.jump-btn').click();
    assert.deepEqual(jumped, [visibleId], 'jump uses the row id');
    assert.ok(modal.classList.contains('hidden'), 'jump closes the modal');

    const unpinned = [];
    window.unpinMessage = (id) => { unpinned.push(id); return Promise.resolve(true); };
    const targetId = list.querySelector('.pinned-message').dataset.messageId;
    list.querySelector('.unpin-btn').click();
    assert.deepEqual(unpinned, [targetId], 'unpin calls the API with the row id');
    // Confirm-first: the row leaves only once the unpin resolves.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(list._pinned.messages.length, 299, 'unpin updates the backing list');
    assert.ok(![...list.querySelectorAll('.pinned-message')]
        .some(el => el.dataset.messageId === targetId), 'unpinned row leaves the DOM');
    assert.equal(list._pinnedRenderKey, undefined, 'stale render signature is dropped after unpin');
});

test('hostile pinned fields stay escaped after windowing', () => {
    const { list } = open([{
        id: 'p1" onclick="alert(1)',
        author_username: '<img src=x onerror=alert(2)>',
        content: '<script>alert(3)</script>',
        created_at: Date.now(),
    }]);
    assert.equal(list.querySelectorAll('script').length, 0);
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.equal(list.querySelectorAll('[onclick]').length, 0);
    assert.equal(list.querySelectorAll('[onerror]').length, 0);
});

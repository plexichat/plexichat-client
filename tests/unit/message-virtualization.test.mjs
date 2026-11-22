// Perf regression: the message list must render only a bounded window of rows
// for large channels, keep spacers that preserve scroll height, and restore
// the exact scroll position after a window swap. These tests exercise the real
// MessageVirtualList and MessageRenderer entry points against happy-dom.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-virtual-list.js');
await import('../../src/js/modules/messages/message-renderer.js');

const VirtualList = window.MessageVirtualList;
const MessageRenderer = window.MessageRenderer;

// Minimal app globals used by createMessageHTML/createMessageElement.
const escapeHtml = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeHtml;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeHtml;
window.loadAvatarByUserId = () => {};
window.getAuthorPresence = () => 'online';

const CHANNEL = 'virtual-chan';

function makeMessages(count) {
    const now = Date.now();
    return Array.from({ length: count }, (_, i) => ({
        id: `v-${i}`,
        channel_id: CHANNEL,
        author_id: i % 2 ? 'user-a' : 'user-b',
        author_username: i % 2 ? 'ana' : 'bo',
        content: `message ${i}`,
        created_at: now + i,
    }));
}

function makeState(messages) {
    const state = {
        currentUser: { id: 'user-a' },
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: messages },
        lastRead: {},
        messagingSettings: { read_receipts_enabled: true, compact_messages_enabled: false },
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

function makeList(scrollTop = 0, clientHeight = 600) {
    const container = document.createElement('div');
    container.className = 'messages-container';
    Object.defineProperty(container, 'clientHeight', { value: clientHeight, configurable: true });
    container.scrollTop = scrollTop;
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    return { container, list };
}

function cleanup(...nodes) {
    nodes.forEach((node) => node?.remove());
    VirtualList.clear(document.getElementById('messages-list'));
}

test('shouldVirtualize only switches on past the threshold', () => {
    assert.equal(VirtualList.shouldVirtualize(makeMessages(20)), false);
    assert.equal(VirtualList.shouldVirtualize(makeMessages(VirtualList.VIRTUALIZE_THRESHOLD)), false);
    assert.equal(VirtualList.shouldVirtualize(makeMessages(VirtualList.VIRTUALIZE_THRESHOLD + 1)), true);
    assert.equal(VirtualList.shouldVirtualize(makeMessages(20), { force: true }), true);
    assert.equal(VirtualList.shouldVirtualize(makeMessages(500), { force: false }), false);
});

test('computeWindow clamps to the list and reserves a buffer on both sides', () => {
    const w = VirtualList.computeWindow(500, { scrollTop: 3200, clientHeight: 600 }, { estimate: 80, buffer: 20 });
    assert.equal(w.startIndex, 20);
    assert.equal(w.endIndex, 68);
    assert.equal(w.padTop, 1600);
    assert.equal(w.padBottom, 34560);
    assert.equal(w.renderCount, 48);

    const top = VirtualList.computeWindow(500, { scrollTop: 0, clientHeight: 600 });
    assert.equal(top.startIndex, 0, 'never starts before the first message');

    const bottom = VirtualList.computeWindow(50, { scrollTop: 100000, clientHeight: 600 });
    assert.equal(bottom.endIndex, 50, 'never ends past the last message');
});

test('renderMessages renders a bounded window of rows plus spacers for a large channel', () => {
    const messages = makeMessages(500);
    makeState(messages);
    const { container, list } = makeList(3200);
    MessageRenderer._lastRenderTime = 0;
    MessageRenderer._lastRenderedChannelId = null;

    const result = MessageRenderer.renderMessages(CHANNEL, {});

    const rows = list.querySelectorAll('.message');
    assert.ok(rows.length > 0, 'some rows render');
    assert.ok(rows.length < 100, `only a window should render, got ${rows.length}`);
    assert.equal(result.renderCount, rows.length);
    assert.equal(result.scrollRestored, 3200);
    assert.equal(container.scrollTop, 3200, 'scroll position survives the window build');

    const topSpacer = list.querySelector('.virtual-spacer-top');
    const bottomSpacer = list.querySelector('.virtual-spacer-bottom');
    assert.ok(topSpacer && bottomSpacer, 'both spacers are present');
    assert.equal(parseFloat(topSpacer.style.height), 1600);
    assert.equal(parseFloat(bottomSpacer.style.height), (500 - result.endIndex) * 80);

    // The window is a real slice of the channel, anchored at the computed index.
    const firstId = rows[0].dataset.messageId;
    assert.ok(messages.findIndex((m) => m.id === firstId) >= result.startIndex);
    cleanup(container);
});

test('scroll swaps the window only when the visible slice moves and restores scroll', () => {
    const messages = makeMessages(500);
    makeState(messages);
    const { container, list } = makeList(3200);
    MessageRenderer._lastRenderTime = 0;
    MessageRenderer._lastRenderedChannelId = null;
    MessageRenderer.renderMessages(CHANNEL, {});

    const before = list.querySelector('.message').dataset.messageId;

    // Small scroll inside one estimated row: no DOM change (the window is
    // computed in whole rows, so a sub-row move must not rebuild).
    container.scrollTop = 3240;
    let update = VirtualList.updateFromList(list);
    assert.equal(update.changed, false, 'scroll inside the buffer does not rebuild');
    assert.equal(list.querySelector('.message').dataset.messageId, before);

    // Large scroll: the slice moves, rows change, scrollTop is preserved.
    container.scrollTop = 8000;
    update = VirtualList.updateFromList(list);
    assert.equal(update.changed, true);
    assert.equal(update.startIndex, 80);
    assert.equal(container.scrollTop, 8000, 'stable scroll restoration after a swap');
    const after = list.querySelector('.message').dataset.messageId;
    assert.notEqual(after, before, 'a different slice of the list is now rendered');
    assert.ok(list.querySelectorAll('.message').length < 100, 'window stays bounded after scroll');
    cleanup(container);
});

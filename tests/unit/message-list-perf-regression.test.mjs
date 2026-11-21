// End-to-end perf regression guard for the message list. It measures the two
// things that actually degrade as a channel grows: how many DOM nodes the list
// owns, and how many row-build/parse operations a repaint performs. Every
// assertion runs against the real MessageVirtualList / MessageRenderer /
// MessageUI / MessageState entry points.
//
// Baseline ("before") numbers are computed in the same test by rendering the
// full message set into a detached host with MessageRenderer.createMessageHTML,
// so the bound tracks the real row markup instead of a magic constant.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

let parseCalls = 0;
globalThis.MessageParser = {
    renderMessageContent(content) {
        parseCalls += 1;
        return content ? String(content).replace(/&/g, '&amp;').replace(/</g, '&lt;') : '';
    },
};

const frameCbs = [];
globalThis.requestAnimationFrame = (cb) => { frameCbs.push(cb); return frameCbs.length; };

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
globalThis.formatTimestamp = () => '12:00';
globalThis.getAvatarInitials = (n) => String(n || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = () => {};
window.setupMessageEventHandlers = () => {};

await import('../../src/js/modules/messages/message-virtual-list.js');
await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
globalThis.MessageRenderer = window.MessageRenderer;
const VirtualList = window.MessageVirtualList;
const MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;

const CHANNEL = 'perf-chan';
const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: { compact_messages_enabled: false, read_receipts_enabled: true },
    currentServer: { id: 'srv' },
    relationships: [],
    members: { srv: [] },
};
globalThis.AppState = state;
window.AppState = state;
window.getAuthorPresence = (id) => MessageState.getAuthorPresence(id);
window.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };
window.MessageScroller = { isNearBottom: () => true, scrollToBottom: () => {} };

const now = Date.now();
function makeMessages(count) {
    return Array.from({ length: count }, (_, i) => ({
        id: `perf-${i}`,
        channel_id: CHANNEL,
        author_id: i % 3 === 0 ? 'user-1' : 'user-2',
        author_username: i % 3 === 0 ? 'me' : 'ana',
        content: `body ${i}`,
        created_at: now + i * 10 * 60 * 1000,
    }));
}

function useMessages(messages) {
    state.messages[CHANNEL] = messages;
}

function makeList(scrollTop = 0, clientHeight = 600) {
    document.body.innerHTML = '';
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

let createCalls = 0;
const realCreate = MessageUI.createMessageElement.bind(MessageUI);
MessageUI.createMessageElement = (...args) => { createCalls += 1; return realCreate(...args); };

const nodeCount = (root) => root.querySelectorAll('*').length;
const rowCount = (root) => root.querySelectorAll('.message').length;

function naiveDomNodeCount(messages) {
    const host = document.createElement('div');
    host.innerHTML = messages.map((m) => MessageRenderer.createMessageHTML(m, false)).join('');
    return nodeCount(host);
}

function reset() {
    frameCbs.length = 0;
    MessageUI._pendingAppends.length = 0;
    MessageUI._appendFrame = 0;
    MessageRenderer.clearContentCache();
    MessageRenderer._lastRenderTime = 0;
    MessageRenderer._lastRenderedChannelId = null;
    MessageUI._lastRenderTime = 0;
    MessageUI._lastRenderedChannelId = null;
    createCalls = 0;
    parseCalls = 0;
}

test.beforeEach(reset);

test('large channels keep both row count and total DOM nodes far below a full render', () => {
    const messages = makeMessages(400);
    useMessages(messages);
    const { list } = makeList(0);
    MessageRenderer.renderMessages(CHANNEL, {});

    const baseline = naiveDomNodeCount(messages);
    assert.ok(rowCount(list) < 100, `only a window of rows renders (got ${rowCount(list)})`);
    assert.ok(nodeCount(list) < baseline * 0.25,
        `virtualized DOM (${nodeCount(list)} nodes) is a fraction of the full render (${baseline})`);
});

test('scroll positions never grow the DOM beyond the window bound', () => {
    const messages = makeMessages(500);
    useMessages(messages);
    const { container, list } = makeList(0);
    MessageRenderer.renderMessages(CHANNEL, {});
    const baseline = naiveDomNodeCount(messages);

    const peaks = [];
    for (const top of [0, 4000, 12000, 24000, 39000]) {
        container.scrollTop = top;
        VirtualList.updateFromList(list);
        peaks.push(rowCount(list));
        assert.ok(rowCount(list) < 100, `bounded rows at scrollTop ${top}`);
        assert.ok(nodeCount(list) < baseline * 0.25, `bounded nodes at scrollTop ${top}`);
        assert.equal(container.scrollTop, top, 'scroll position is restored after each window swap');
    }
    assert.ok(Math.max(...peaks) < 100);
});

test('repaints of a small channel build zero rows and parse zero messages', () => {
    useMessages(makeMessages(6));
    const { list } = makeList(0);
    MessageUI.renderMessages(CHANNEL, {}, true);
    const before = [...list.querySelectorAll('.message')];
    const nodesBefore = nodeCount(list);
    const parsesAfterFirst = parseCalls;

    createCalls = 0;
    for (let i = 0; i < 12; i += 1) MessageUI.renderMessages(CHANNEL, {}, true);

    assert.equal(createCalls, 0, 'no row rebuilt across 12 repaints');
    assert.equal(parseCalls, parsesAfterFirst, 'no content re-parsed across 12 repaints');
    assert.ok([...list.querySelectorAll('.message')].length === before.length && [...list.querySelectorAll('.message')].every((node, i) => node === before[i]), 'node identity is stable');
    assert.equal(nodeCount(list), nodesBefore, 'DOM node count does not creep up');
});

test('a 20-message burst performs one DOM insertion', () => {
    useMessages(makeMessages(2));
    const { list } = makeList(0);
    MessageUI.renderMessages(CHANNEL, {}, true);
    const rowsBefore = rowCount(list);

    let fragmentAppends = 0;
    const originalAppend = list.appendChild.bind(list);
    list.appendChild = (node) => {
        if (node.nodeType === 11) fragmentAppends += 1;
        return originalAppend(node);
    };

    for (let i = 0; i < 20; i += 1) {
        MessageState.handleNewMessage({
            id: `incoming-${i}`, channel_id: CHANNEL, author_id: 'user-2',
            author_username: 'ana', content: `new ${i}`, created_at: now + i,
        }, {});
    }
    assert.equal(frameCbs.length, 1, 'one frame scheduled for the burst');
    assert.equal(fragmentAppends, 0, 'no insertion before the frame');

    frameCbs.shift()();
    assert.equal(fragmentAppends, 1, 'one fragment insertion for 20 messages');
    assert.equal(rowCount(list), rowsBefore + 20, 'every message reached the DOM');
});

test('the parsed-content cache stays bounded after a long history', () => {
    useMessages(makeMessages(20));
    makeList(0);
    const longHistory = makeMessages(500).map((m) => ({ ...m, id: `hist-${m.id}` }));
    for (const message of longHistory) MessageRenderer.getParsedContent(message);
    assert.ok(MessageRenderer._contentCache.size <= MessageRenderer.CONTENT_CACHE_MAX,
        'content cache never exceeds its bound');
});

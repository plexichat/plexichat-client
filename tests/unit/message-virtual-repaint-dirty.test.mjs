// Perf regression: repainting a virtualized channel rebuilt every mounted row
// even when nothing render-relevant changed (a reaction on an off-screen
// message, a read-marker move, a repeated repaint). renderWindow now accepts a
// row signature and keeps unchanged rows; a fully unchanged repaint skips the
// DOM entirely. Assertions are deterministic operation counts and node
// identities, never wall-clock time.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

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
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;
const VirtualList = window.MessageVirtualList;

const CHANNEL = 'virtual-repaint-chan';
const TOTAL = 5000;
const VIEWPORT_HEIGHT = 600;
const now = Date.now();

const state = {
    currentUser: { id: 'user-a' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: { compact_messages_enabled: false, read_receipts_enabled: true },
    currentServer: { id: 'srv-1' },
    relationships: [{ user_id: 'user-b', presence: { status: 'offline' } }],
    members: { 'srv-1': [] },
};
globalThis.AppState = state;
window.AppState = state;
window.getAuthorPresence = (id) => MessageState.getAuthorPresence(id);
window.MessageScroller = { isNearBottom: () => true, scrollToBottom: () => {} };
window.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };

function makeMessages() {
    return Array.from({ length: TOTAL }, (_, i) => ({
        id: `m-${i}`,
        channel_id: CHANNEL,
        author_id: i % 2 ? 'user-a' : 'user-b',
        author_username: i % 2 ? 'ana' : 'bo',
        content: `body ${i}`,
        created_at: now + i * 1000,
    }));
}

let createCalls = 0;
const realCreate = MessageUI.createMessageElement.bind(MessageUI);
MessageUI.createMessageElement = (...args) => {
    createCalls += 1;
    return realCreate(...args);
};

function mount(scrollTop = 0) {
    document.body.innerHTML = '';
    state.messages[CHANNEL] = makeMessages();
    state.lastRead = {};
    const container = document.createElement('div');
    container.className = 'messages-container';
    Object.defineProperty(container, 'clientHeight', { configurable: true, get: () => VIEWPORT_HEIGHT });
    let top = scrollTop;
    Object.defineProperty(container, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (value) => { top = Math.max(0, Number(value) || 0); },
    });
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    MessageUI._lastRenderTime = 0;
    MessageUI._lastRenderedChannelId = null;
    createCalls = 0;
    MessageUI.renderMessages(CHANNEL, {}, true);
    return { container, list, messages: state.messages[CHANNEL] };
}

function rows(list) {
    return [...list.querySelectorAll('.message')];
}

function repaint() {
    MessageUI._lastRenderTime = 0;
    return MessageUI.renderMessages(CHANNEL, {}, true);
}

test('an unchanged repaint of a virtualized channel touches no DOM', () => {
    const { list } = mount();
    const before = rows(list);
    assert.ok(before.length > 0 && before.length <= VirtualList.MAX_MOUNTED_ROWS);

    createCalls = 0;
    const stats = repaint();

    assert.equal(createCalls, 0, 'no row was rebuilt');
    assert.equal(stats.skipped, true, 'the repaint was recognized as unchanged');
    assert.equal(stats.reused, stats.renderCount, 'every mounted row was kept');
    const after = rows(list);
    assert.equal(after.length, before.length);
    assert.ok(after.every((node, i) => node === before[i]), 'row identity and order are preserved');
});

test('a reaction on an off-screen message rebuilds nothing', () => {
    const { list, messages } = mount(3200);
    const mounted = list._virtual.window;
    const offIndex = Math.min(TOTAL - 1, mounted.endIndex + 500);
    messages[offIndex].reactions = [{ emoji: '👍', count: 1, me: true }];

    createCalls = 0;
    const stats = repaint();

    assert.equal(createCalls, 0, 'an off-screen change never rebuilds mounted rows');
    assert.equal(stats.skipped, true);
});

test('a reaction on a mounted row rebuilds exactly that row', () => {
    const { list, messages } = mount();
    const targetIndex = list._virtual.window.startIndex;
    const targetId = String(messages[targetIndex].id);
    const before = rows(list);
    const targetBefore = before.find((row) => row.dataset.messageId === targetId);

    messages[targetIndex].reactions = [{ emoji: '❤️', count: 1, me: true }];
    createCalls = 0;
    const stats = repaint();

    assert.equal(createCalls, 1, 'only the changed row is built');
    assert.equal(stats.reused, stats.renderCount - 1);
    assert.ok(!stats.skipped, 'a changed row cannot skip the rebuild');
    const after = rows(list);
    const targetAfter = after.find((row) => row.dataset.messageId === targetId);
    assert.notEqual(targetAfter, targetBefore, 'the changed row is a fresh node');
    assert.ok(targetAfter.querySelector('.reaction'), 'the new reaction is rendered');
    const untouched = after.find((row) => row.dataset.messageId !== targetId);
    const untouchedBefore = before.find((row) => row.dataset.messageId === untouched.dataset.messageId);
    assert.equal(untouched, untouchedBefore, 'every other row keeps its exact node');
});

test('an edited mounted row is rebuilt and shows the new content', () => {
    const { list, messages } = mount();
    const targetIndex = list._virtual.window.startIndex + 1;
    messages[targetIndex].content = 'edited body';

    createCalls = 0;
    repaint();

    assert.equal(createCalls, 1, 'an edit rebuilds one row');
    const row = rows(list).find((el) => el.dataset.messageId === String(messages[targetIndex].id));
    assert.match(row.textContent, /edited body/);
});

test('the last-read divider moves without rebuilding any row', () => {
    const { list, messages } = mount();
    const mounted = list._virtual.window;
    state.lastRead[CHANNEL] = { messageId: messages[mounted.startIndex + 1].id };

    createCalls = 0;
    const stats = repaint();

    assert.equal(createCalls, 0, 'moving the divider is not a row change');
    assert.equal(stats.reused, stats.renderCount);
    assert.ok(list.querySelector('.last-read-divider'), 'the divider is seated');
});

test('appending past the window still resizes the bottom spacer', () => {
    const { list, messages } = mount();
    const before = rows(list);
    const spacerBefore = parseFloat(list.querySelector('.virtual-spacer-bottom').style.height);
    messages.push({
        id: 'm-appended',
        channel_id: CHANNEL,
        author_id: 'user-a',
        author_username: 'ana',
        content: 'new tail',
        created_at: now + TOTAL * 1000,
    });

    createCalls = 0;
    const stats = repaint();

    assert.equal(createCalls, 0, 'the mounted rows are unchanged');
    assert.ok(!stats.skipped, 'the spacer height changed, so the DOM must be updated');
    const spacerAfter = parseFloat(list.querySelector('.virtual-spacer-bottom').style.height);
    assert.equal(spacerAfter, spacerBefore + VirtualList.MESSAGE_HEIGHT_ESTIMATE,
        'the bottom spacer accounts for the new message');
    assert.ok(rows(list).every((node, i) => node === before[i]), 'rows keep their nodes');
});

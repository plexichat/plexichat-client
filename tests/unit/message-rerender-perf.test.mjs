// Perf regression: presence and typing events must not rebuild message rows.
// Rows are reconciled by a render signature and unchanged DOM nodes are kept;
// presence dots are patched in place. Counts come from the real MessageUI.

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

await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
// The renderer module sets window.MessageRenderer (browser global); expose it
// as a bare global too so MessageUI delegates to the canonical row builder in
// this Node/happy-dom environment.
globalThis.MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;

const CHANNEL = 'rerender-chan';
const rel = { user_id: 'user-2', presence: { status: 'offline' } };
const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: { compact_messages_enabled: false, read_receipts_enabled: true },
    currentServer: { id: 'srv-1' },
    relationships: [rel],
    members: { 'srv-1': [] },
};
globalThis.AppState = state;
window.AppState = state;
window.getAuthorPresence = (id) => MessageState.getAuthorPresence(id);

const now = Date.now();
state.messages[CHANNEL] = [0, 1, 2, 3].map((i) => ({
    id: `row-${i}`,
    channel_id: CHANNEL,
    author_id: i === 0 ? 'user-1' : 'user-2',
    author_username: i === 0 ? 'me' : 'ana',
    content: `body ${i}`,
    created_at: now + i * 10 * 60 * 1000,
}));

let createCalls = 0;
const realCreate = MessageUI.createMessageElement.bind(MessageUI);
MessageUI.createMessageElement = (...args) => { createCalls += 1; return realCreate(...args); };

function makeList() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'messages-container';
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    return list;
}

const list = makeList();
MessageUI._lastRenderTime = 0;
MessageUI._lastRenderedChannelId = null;
createCalls = 0;
MessageUI.renderMessages(CHANNEL, {}, true);
const initialRows = [...list.querySelectorAll('.message')];

test('initial render builds one row per message and tags its signature', () => {
    assert.equal(initialRows.length, 4);
    assert.equal(createCalls, 4, 'four rows built on the first paint');
    assert.equal(list.dataset.renderedChannel, CHANNEL);
    for (const row of initialRows) assert.ok(row._signature, 'row carries a render signature');
});

test('a presence update patches the dot in place without rebuilding rows', () => {
    const before = [...list.querySelectorAll('.message')];
    createCalls = 0;
    rel.presence.status = 'online';
    const updated = MessageState.refreshMessagePresence('user-2');
    const after = [...list.querySelectorAll('.message')];

    assert.equal(createCalls, 0, 'no message row rebuilt for a presence flip');
    assert.ok(after.length === before.length && after.every((node, i) => node === before[i]), 'every row keeps its DOM identity');
    assert.equal(updated, 3, 'only the matching authors dots changed');
    const dot = after[1].querySelector('.presence-dot');
    assert.match(dot.className, /\bonline\b/);
});

test('typing start/stop never touch message rows', () => {
    const before = [...list.querySelectorAll('.message')];
    createCalls = 0;
    let indicatorCalls = 0;
    window.updateTypingIndicator = () => { indicatorCalls += 1; };
    MessageState.handleTypingStart({ channel_id: CHANNEL, user_id: 'user-2', username: 'ana' });
    MessageState.handleTypingStop({ channel_id: CHANNEL, user_id: 'user-2' });

    assert.equal(indicatorCalls, 2, 'only the typing indicator is updated');
    assert.equal(createCalls, 0, 'no message row rebuilt for typing events');
    assert.ok([...list.querySelectorAll('.message')].length === before.length && [...list.querySelectorAll('.message')].every((node, i) => node === before[i]));
});

test('a forced repaint reuses all unchanged rows', () => {
    const before = [...list.querySelectorAll('.message')];
    createCalls = 0;
    const stats = MessageUI.renderMessages(CHANNEL, {}, true);
    assert.equal(stats.reused, 4);
    assert.equal(stats.replaced, 0);
    assert.equal(createCalls, 0, 'no DOM work for identical state');
    assert.ok([...list.querySelectorAll('.message')].length === before.length && [...list.querySelectorAll('.message')].every((node, i) => node === before[i]), 'node identity preserved');
});

test('only the changed message is rebuilt on a repaint', () => {
    const before = [...list.querySelectorAll('.message')];
    createCalls = 0;
    state.messages[CHANNEL][2].content = 'edited body';
    const stats = MessageUI.renderMessages(CHANNEL, {}, true);

    assert.equal(stats.replaced, 1, 'exactly one row rebuilt');
    assert.equal(stats.reused, 3, 'other rows reused');
    assert.equal(createCalls, 1);
    const after = [...list.querySelectorAll('.message')];
    assert.equal(after[0], before[0]);
    assert.equal(after[1], before[1]);
    assert.notEqual(after[2], before[2]);
    assert.equal(after[3], before[3]);
    assert.match(after[2].textContent, /edited body/);
});

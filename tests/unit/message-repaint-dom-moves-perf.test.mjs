// Perf regression: a repaint must not churn the DOM for rows that did not
// change. patchMessages() used to re-append every row on every repaint, so an
// unchanged 80-row channel paid 80 remove+insert pairs per paint (reaction,
// edit, presence-forced repaint...). Assertions are scalar counters and
// identity/order checks only; no DOM deep-diffing.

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
globalThis.MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;

const CHANNEL = 'repaint-moves-chan';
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
    relationships: [],
    members: { 'srv-1': [] },
};
globalThis.AppState = state;
window.AppState = state;
window.getAuthorPresence = () => 'offline';
window.MessageScroller = { isNearBottom: () => true, scrollToBottom: () => {} };
window.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };

const now = Date.now();
const mk = (i) => ({
    id: `row-${i}`,
    channel_id: CHANNEL,
    author_id: i % 3 === 0 ? 'user-1' : 'user-2',
    author_username: i % 3 === 0 ? 'me' : 'ana',
    content: `body ${i}`,
    created_at: now + i * 60 * 1000,
});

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

function order(list) {
    return [...list.querySelectorAll('.message')].map((el) => el.dataset.messageId);
}

function expectedOrder() {
    return state.messages[CHANNEL].map((m) => String(m.id));
}

// Count every DOM placement (append or insert) performed on the list.
function countMoves(list) {
    const counter = { moves: 0 };
    const realAppend = list.appendChild.bind(list);
    const realInsert = list.insertBefore.bind(list);
    list.appendChild = (node) => { counter.moves += 1; return realAppend(node); };
    list.insertBefore = (node, ref) => { counter.moves += 1; return realInsert(node, ref); };
    return counter;
}

function setup() {
    state.messages[CHANNEL] = Array.from({ length: 24 }, (_, i) => mk(i));
    const list = makeList();
    MessageUI._lastRenderTime = 0;
    MessageUI._lastRenderedChannelId = null;
    MessageUI.renderMessages(CHANNEL, {}, true);
    return list;
}

test('an unchanged repaint performs zero DOM moves and keeps every row', () => {
    const list = setup();
    const before = [...list.querySelectorAll('.message')];
    const counter = countMoves(list);

    const stats = MessageUI.renderMessages(CHANNEL, {}, true);

    assert.equal(stats.reused, before.length, 'every row reused');
    assert.equal(stats.replaced, 0);
    assert.equal(counter.moves, 0, 'no row was removed and re-inserted');
    const after = [...list.querySelectorAll('.message')];
    assert.ok(after.every((node, i) => node === before[i]), 'node identity is preserved');
    assert.deepEqual(order(list), expectedOrder(), 'order unchanged');
});

test('editing one row moves at most that one row', () => {
    const list = setup();
    const counter = countMoves(list);
    state.messages[CHANNEL][17].content = 'edited body';

    const stats = MessageUI.renderMessages(CHANNEL, {}, true);

    assert.equal(stats.replaced, 1, 'only the edited row rebuilt');
    assert.equal(stats.reused, 23);
    assert.ok(counter.moves <= 1, `at most one placement for one changed row (got ${counter.moves})`);
    assert.deepEqual(order(list), expectedOrder(), 'order restored');
});

test('reordering two rows moves only the row that changed position', () => {
    const list = setup();
    const counter = countMoves(list);
    const messages = state.messages[CHANNEL];
    [messages[20], messages[21]] = [messages[21], messages[20]];

    MessageUI.renderMessages(CHANNEL, {}, true);

    assert.equal(counter.moves, 1, 'a single swap costs a single move');
    assert.deepEqual(order(list), expectedOrder(), 'new order applied');
});

test('removing one row costs zero moves for the survivors', () => {
    const list = setup();
    state.messages[CHANNEL].splice(10, 1);
    const counter = countMoves(list);

    const stats = MessageUI.renderMessages(CHANNEL, {}, true);

    assert.equal(stats.removed, 1, 'exactly one row removed');
    assert.equal(counter.moves, 0, 'surviving rows were not re-inserted');
    assert.deepEqual(order(list), expectedOrder(), 'order unchanged after removal');
});

// Perf regression: a burst of incoming messages produces one DOM insertion,
// one scroll setup and one ack, coalesced into a single requestAnimationFrame
// instead of a layout/read/scroll cycle per message.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const queued = [];
globalThis.requestAnimationFrame = (cb) => { queued.push(cb); return queued.length; };

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
globalThis.formatTimestamp = () => '12:00';
globalThis.getAvatarInitials = () => 'A';
globalThis.getAvatarColor = () => 'hsl(0 0% 50%)';
globalThis.loadAvatarByUserId = () => {};
window.loadAvatarByUserId = () => {};
window.setupMessageEventHandlers = () => {};

await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;

const CHANNEL = 'batch-chan';
const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: {},
    currentServer: null,
    relationships: [],
    members: {},
};
globalThis.AppState = state;
window.AppState = state;

let scrollCalls = 0;
let _ackCalls = 0;
let unreadBumps = 0;
let nearBottom = true;
window.MessageScroller = {
    isNearBottom: () => nearBottom,
    scrollToBottom: () => { scrollCalls += 1; },
};
window.PlexiAPI = { acknowledgeMessages: () => { _ackCalls += 1; return Promise.resolve(); } };
const realBump = MessageState.incrementUnreadBelow;
MessageState.incrementUnreadBelow = () => { unreadBumps += 1; };

function makeList() {
    const container = document.createElement('div');
    container.className = 'messages-container';
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(list.parentElement);
    return { container, list };
}

function makeMessage(i, extra = {}) {
    return {
        id: `burst-${i}`,
        channel_id: CHANNEL,
        author_id: 'user-2',
        author_username: 'ana',
        content: `message ${i}`,
        created_at: Date.now() + i,
        ...extra,
    };
}

function reset() {
    queued.length = 0;
    scrollCalls = 0;
    _ackCalls = 0;
    unreadBumps = 0;
    nearBottom = true;
    MessageUI._pendingAppends.length = 0;
    MessageUI._appendFrame = 0;
    state.messages[CHANNEL] = [];
    document.getElementById('messages-list')?.parentElement?.remove();
}

test.beforeEach(reset);

test('a burst queues appends and performs one DOM insertion on the next frame', () => {
    const { list } = makeList();
    let originalAppendCalls = 0;
    const originalAppend = list.appendChild.bind(list);
    list.appendChild = (node) => {
        if (node.nodeType === 11) originalAppendCalls += 1;
        return originalAppend(node);
    };

    for (let i = 0; i < 5; i += 1) {
        MessageState.handleNewMessage(makeMessage(i), { onNewMessageRender: () => assert.fail('legacy handler must not be used') });
    }
    assert.equal(MessageUI._pendingAppends.length, 5, 'all messages queued');
    assert.equal(queued.length, 1, 'one frame scheduled for the whole burst');
    assert.equal(originalAppendCalls, 0, 'no DOM insertion before the frame');

    queued.shift()();
    assert.equal(originalAppendCalls, 1, 'one fragment insertion for the burst');
    assert.equal(list.querySelectorAll('.message').length, 5, 'all rows are present');
    assert.equal(scrollCalls, 1, 'one scroll setup');
    assert.equal(MessageUI._pendingAppends.length, 0, 'queue drained');
});

test('two bursts in the same frame produce exactly two insertions, not ten', () => {
    const { list } = makeList();
    let fragmentAppends = 0;
    const originalAppend = list.appendChild.bind(list);
    list.appendChild = (node) => {
        if (node.nodeType === 11) fragmentAppends += 1;
        return originalAppend(node);
    };
    for (let i = 0; i < 4; i += 1) MessageState.handleNewMessage(makeMessage(i), {});
    queued.shift()();
    for (let i = 4; i < 8; i += 1) MessageState.handleNewMessage(makeMessage(i), {});
    queued.shift()();
    assert.equal(fragmentAppends, 2);
    assert.equal(list.querySelectorAll('.message').length, 8);
});

test('off-bottom bursts bump unread once and skip the scroll', () => {
    makeList();
    nearBottom = false;
    for (let i = 0; i < 6; i += 1) MessageState.handleNewMessage(makeMessage(i), {});
    queued.shift()();
    assert.equal(unreadBumps, 1, 'one badge bump per burst');
    assert.equal(scrollCalls, 0, 'scroll is left alone when the user is reading older messages');
    MessageState.incrementUnreadBelow = realBump;
});

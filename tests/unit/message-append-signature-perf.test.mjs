// Perf regression: a burst of incoming messages must stamp each appended row
// with its own compact context -- the same one a repaint computes via
// _shouldCompactAt(). The old append path used the LAST channel index for every
// row in the burst, so the first row carried a stale _signature and the next
// repaint rebuilt it needlessly. Assertions are scalar counters / identity
// checks only; no DOM deep-diffing.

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

await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
globalThis.MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;
const MessageState = window.MessageState;

const CHANNEL = 'append-sig-chan';
const state = {
    currentUser: { id: 'me' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: { compact_messages_enabled: true, read_receipts_enabled: true },
    currentServer: null,
    relationships: [],
    members: {},
};
globalThis.AppState = state;
window.AppState = state;
window.MessageScroller = { isNearBottom: () => true, scrollToBottom: () => {} };
window.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };

const now = 1_700_000_000_000;
const mk = (id, author, offset) => ({
    id, channel_id: CHANNEL, author_id: author, author_username: author,
    content: `body ${id}`, created_at: now + offset * 1000,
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

let createCalls = 0;
const realCreate = MessageUI.createMessageElement.bind(MessageUI);
MessageUI.createMessageElement = (...args) => { createCalls += 1; return realCreate(...args); };

function reset() {
    queued.length = 0;
    createCalls = 0;
    MessageUI._pendingAppends.length = 0;
    MessageUI._appendFrame = 0;
    MessageUI._lastRenderTime = 0;
    MessageUI._lastRenderedChannelId = null;
    document.body.innerHTML = '';
}

test.beforeEach(reset);

test('a burst append produces rows whose signatures match a repaint', () => {
    const list = makeList();
    // Two existing messages from different authors: neither should compact.
    state.messages[CHANNEL] = [mk('old-0', 'alice', 0), mk('old-1', 'bob', 1)];
    MessageUI.renderMessages(CHANNEL, {}, true);
    const before = [...list.querySelectorAll('.message')];
    assert.equal(before.length, 2);

    // Three same-author messages appended in one burst. The first one's real
    // predecessor is 'bob' (different author) so it must NOT compact, while
    // the two after it legitimately do.
    for (let i = 0; i < 3; i += 1) {
        MessageState.handleNewMessage(mk(`new-${i}`, 'carol', 2 + i), {});
    }
    assert.equal(queued.length, 1, 'one frame queued for the burst');
    queued.shift()(); // flush the append queue
    assert.equal(list.querySelectorAll('.message').length, 5, 'all rows appended');

    // A forced repaint must reuse every row: no stale compact signature left
    // behind by the append path.
    createCalls = 0;
    const stats = MessageUI.renderMessages(CHANNEL, {}, true);
    assert.equal(stats.replaced, 0, 'no row rebuilt on the repaint after a burst append');
    assert.equal(stats.reused, 5, 'all five rows reused');
    assert.equal(createCalls, 0, 'no row builder invoked on the repaint');

    const after = [...list.querySelectorAll('.message')];
    assert.equal(after.length, before.length + 3);
    assert.ok(after[0] === before[0] && after[1] === before[1], 'pre-existing rows keep identity');
});

test('the appended row carries the canonical compact flag for its own index', () => {
    const list = makeList();
    state.messages[CHANNEL] = [mk('base-0', 'alice', 0), mk('base-1', 'bob', 1)];
    MessageUI.renderMessages(CHANNEL, {}, true);

    for (let i = 0; i < 3; i += 1) {
        MessageState.handleNewMessage(mk(`burst-${i}`, 'carol', 2 + i), {});
    }
    queued.shift()();

    const messages = state.messages[CHANNEL];
    for (let i = 0; i < messages.length; i += 1) {
        const row = list.querySelector(`.message[data-message-id="${messages[i].id}"]`);
        assert.ok(row, `row ${messages[i].id} is mounted`);
        const canonical = MessageUI._shouldCompactAt(messages, i) ? '1' : '0';
        const carried = String(row._signature).split('|').at(-2);
        assert.equal(carried, canonical, `row ${messages[i].id} has the canonical compact bit`);
    }
});

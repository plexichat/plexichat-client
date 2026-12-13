// Regression: the unread "New" divider must stay at the read boundary across a
// patch repaint.
//
// patchMessages re-appends every message row to restore channel order, and
// appendChild moves a node that is already mounted. The divider is not a
// message row, so it was left behind while every row moved after it: the first
// repaint (a reaction toggle, an edit, a presence refresh) dragged the divider
// above the whole channel. The patch path must re-seat it from the live read
// marker, exactly like a full render.
//
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const CHANNEL = 'divider-channel';
const AppState = {
    currentUser: { id: 'me' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    lastRead: {},
    messagingSettings: {},
};
globalThis.AppState = AppState;
win.AppState = AppState;

await import('../../src/js/modules/messages/message-ui.js');
const MessageUI = win.MessageUI;

function makeMessages() {
    return [1, 2, 3, 4].map((n) => ({
        id: `m${n}`,
        channel_id: CHANNEL,
        author_id: 'me',
        author_username: 'me',
        content: `message ${n}`,
    }));
}

function mount(messages, lastReadId) {
    document.body.innerHTML = '';
    const list = document.createElement('div');
    list.id = 'messages-list';
    document.body.appendChild(list);
    AppState.messages[CHANNEL] = messages;
    AppState.lastRead = lastReadId ? { [CHANNEL]: { messageId: lastReadId } } : {};
    MessageUI.createMessageElement = (message) => {
        const el = document.createElement('div');
        el.className = 'message';
        el.dataset.messageId = String(message.id);
        el.textContent = message.content;
        return el;
    };
    // A fresh list is a fresh channel paint: drop the throttle memo.
    MessageUI._lastRenderedChannelId = null;
    MessageUI._lastRenderTime = 0;
    MessageUI.renderMessages(CHANNEL, {}, true);
    return list;
}

/** Child order with the divider collapsed to one token. */
function layout(list) {
    return [...list.children].map((el) => (
        el.classList.contains('last-read-divider') ? 'NEW' : el.dataset.messageId
    ));
}

test('a patch repaint keeps the unread divider at the read boundary', () => {
    const list = mount(makeMessages(), 'm2');
    assert.deepEqual(layout(list), ['m1', 'm2', 'NEW', 'm3', 'm4']);

    // A reaction toggle / edit repaints through patchMessages.
    AppState.messages[CHANNEL][2].content = 'message 3, edited';
    MessageUI.renderMessages(CHANNEL, {}, true);

    assert.deepEqual(
        layout(list),
        ['m1', 'm2', 'NEW', 'm3', 'm4'],
        'the divider must not be dragged above every message by the repaint',
    );
});

test('a patch repaint moves the divider when the read marker advances', () => {
    const list = mount(makeMessages(), 'm2');
    AppState.lastRead[CHANNEL] = { messageId: 'm3' };
    MessageUI.renderMessages(CHANNEL, {}, true);
    assert.deepEqual(layout(list), ['m1', 'm2', 'm3', 'NEW', 'm4']);
});

test('a patch repaint drops the divider once everything is read', () => {
    const list = mount(makeMessages(), 'm2');
    AppState.lastRead[CHANNEL] = { messageId: 'm4' };
    MessageUI.renderMessages(CHANNEL, {}, true);
    assert.deepEqual(layout(list), ['m1', 'm2', 'm3', 'm4']);
});

// Message history pagination ("Load older messages") rebuilds #messages-list
// from scratch. When a keyboard/screen-reader user was focused on a row inside
// that list, the re-render dropped focus to <body> (or left it on a detached
// node), losing their place. The insertion path must restore focus to the same
// message after prepending older messages, falling back to the first newly
// loaded row. Scalar/attribute assertions only; the DOM is a plain object stub.
import test from 'node:test';
import assert from 'node:assert/strict';

const CHANNEL = 'c1';

function makeRow(id, className = 'message', dataset) {
    return {
        className,
        dataset: dataset !== undefined ? dataset : { messageId: String(id) },
        attributes: Object.create(null),
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); },
        setAttribute(name, value) { this.attributes[name] = value; },
        closest(sel) { return sel === '.message' && this.className === 'message' ? this : null; },
        focus(opts) {
            this.focusCalls = (this.focusCalls || 0) + 1;
            this.focusOpts = opts;
            globalThis.document.activeElement = this;
        },
    };
}

let rows = [];
const list = {
    contains(el) { return rows.indexOf(el) !== -1; },
    querySelectorAll(sel) { return sel === '.message' ? rows.slice() : []; },
};

const container = { scrollTop: 120, scrollHeight: 5000, clientHeight: 500 };

globalThis.window = {};
globalThis.document = {
    activeElement: null,
    getElementById(id) { return id === 'messages-list' ? list : null; },
};
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };

const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    lastRead: {},
    relationships: [],
    members: {},
    messagingSettings: {},
};
globalThis.AppState = state;
globalThis.window.AppState = state;

const older = [
    { id: 'old-1', author_id: 'x', content: 'older 1', created_at: 1 },
    { id: 'old-2', author_id: 'x', content: 'older 2', created_at: 2 },
];
globalThis.PlexiAPI = {
    getMessages: () => Promise.resolve(older.slice()),
};
globalThis.getCachedMessages = async () => [];
globalThis.clearChannelMessages = async () => {};
globalThis.cacheMessages = async () => {};
globalThis.decryptChannelMessageContent = undefined;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;
// Avoid the first-call account-scope reset wiping the seeded messages below.
MessageState._accountScope = 'user-1';

// The render bridge rebuilds rows from AppState (mirrors innerHTML="" + append).
window.renderMessages = () => {
    container.scrollHeight += 1000; // prepended rows grew the list
    rows = (state.messages[CHANNEL] || []).map((m) => makeRow(m.id));
};

async function prepend() {
    await MessageState.loadMoreMessages(CHANNEL, container);
}

test('focused message row keeps focus after older messages are prepended', async () => {
    const kept = makeRow('m-2');
    rows = [makeRow('m-1'), kept, makeRow('m-3')];
    state.messages[CHANNEL] = [
        { id: 'm-1', created_at: 10 },
        { id: 'm-2', created_at: 11 },
        { id: 'm-3', created_at: 12 },
    ];
    document.activeElement = kept;

    await prepend();

    assert.equal(document.activeElement.dataset.messageId, 'm-2',
        'focus is restored to the message that was focused before the prepend');
    assert.equal(document.activeElement.focusOpts?.preventScroll, true,
        'focus is restored without scrolling so the scroll anchor is preserved');
    assert.equal(document.activeElement.focusCalls, 1, 'focus is applied exactly once');
});

test('focus on the load-older button falls back to the first newly loaded message', async () => {
    const button = makeRow('btn', 'btn-load-more', {});
    rows = [button, makeRow('m-1')];
    state.messages[CHANNEL] = [{ id: 'm-1', created_at: 10 }];
    document.activeElement = button;

    await prepend();

    assert.equal(document.activeElement.dataset.messageId, 'old-1',
        'focus lands on the first newly loaded message when the trigger was not a row');
});

test('focus elsewhere is not stolen by pagination', async () => {
    const composer = makeRow('composer', 'composer', {});
    rows = [makeRow('m-1')];
    state.messages[CHANNEL] = [{ id: 'm-1', created_at: 10 }];
    document.activeElement = composer; // outside the list

    await prepend();

    assert.equal(document.activeElement, composer, 'focus outside the message list is left untouched');
});

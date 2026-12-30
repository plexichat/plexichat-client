// Regression: a message row that throws while painting used to abort the whole
// render. The shared #messages-list kept the previous channel's rows (or was
// left blank mid-rebuild), no recovery UI was offered, and the rejection
// escaped from selectChannel / gateway callbacks. The message view now owns a
// boundary: a failed paint is replaced by one alert with Retry and Return, a
// repeated failure rebuilds the state instead of stranding a disabled Retry,
// and a successful retry replaces the stale view.
//
// happy-dom hosts the shared list; assertions are scalar / attribute checks
// (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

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
globalThis.MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;

const CHANNEL_A = 'boundary-a';
const CHANNEL_B = 'boundary-b';
const state = {
    currentUser: { id: 'me' },
    currentChannel: { id: CHANNEL_A },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
    lastRead: {},
    messagingSettings: {},
    currentServer: null,
    relationships: [],
    members: {},
    channels: {},
};
globalThis.AppState = state;
window.AppState = state;
window.MessageScroller = {
    isNearBottom: () => true,
    scrollToBottom: () => {},
    setupScrollListener: () => {},
};
window.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };

const handlers = { setupMessageEventHandlers: () => {} };
const msg = (id, channel, offset = 0) => ({
    id,
    channel_id: channel,
    author_id: 'u1',
    author_username: 'alice',
    content: `body ${id}`,
    created_at: 1000 + offset,
});

let savedCreate = null;

function seed() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'messages-container';
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    state.messages = {
        [CHANNEL_A]: [msg('a1', CHANNEL_A), msg('a2', CHANNEL_A, 1)],
        [CHANNEL_B]: [msg('b1', CHANNEL_B), msg('b2', CHANNEL_B, 1)],
    };
    state.currentChannel = { id: CHANNEL_A };
    MessageUI._lastGoodChannelId = null;
    return list;
}

function breakCreate(message) {
    savedCreate = MessageUI.createMessageElement.bind(MessageUI);
    MessageUI.createMessageElement = () => {
        throw new Error(message);
    };
}

function restoreCreate() {
    if (savedCreate) MessageUI.createMessageElement = savedCreate;
    savedCreate = null;
}

test('a throwing render becomes one recoverable alert instead of a stale or blank list', () => {
    const list = seed();
    MessageUI.renderMessages(CHANNEL_A, handlers, true);
    assert.equal(list.querySelectorAll('.message').length, 2, 'baseline view painted');

    breakCreate('render exploded\n    at MessageUI.renderMessages <img src=x onerror="globalThis.__boundaryXss=1">');
    try {
        assert.doesNotThrow(
            () => MessageUI.renderMessages(CHANNEL_B, handlers, true),
            'a render bug must not escape the view',
        );
    } finally {
        restoreCreate();
    }

    const alerts = list.querySelectorAll('.messages-render-error');
    assert.equal(alerts.length, 1, 'exactly one error state is mounted');
    assert.equal(alerts[0].getAttribute('role'), 'alert', 'the boundary is announced');
    assert.equal(list.querySelectorAll('.message').length, 0, 'the stale channel rows are gone');
    const text = String(list.textContent);
    assert.equal(text.includes('render exploded'), false, 'the raw error message is never rendered');
    assert.equal(text.includes('at MessageUI'), false, 'stack frames are never rendered');
    assert.equal(list.querySelector('[onerror]'), null, 'error text is never parsed as markup');
    assert.equal(globalThis.__boundaryXss, undefined, 'no injected handler ran');
    assert.ok(list.querySelector('.messages-render-retry'), 'Retry is offered');
    assert.ok(list.querySelector('.messages-render-return'), 'Return is offered');
    assert.equal(MessageUI._lastGoodChannelId, CHANNEL_A, 'the last good view is remembered');
});

test('Retry re-runs the paint and a repeated failure leaves a usable control', () => {
    const list = seed();
    let attempts = 0;
    savedCreate = MessageUI.createMessageElement.bind(MessageUI);
    MessageUI.createMessageElement = () => {
        attempts += 1;
        throw new Error('still broken');
    };
    MessageUI.renderMessages(CHANNEL_A, handlers, true);
    const firstRetry = list.querySelector('.messages-render-retry');
    assert.ok(firstRetry, 'the failed first paint offers Retry');
    const before = attempts;
    firstRetry.click();
    assert.equal(attempts > before, true, 'Retry actually re-ran the render');

    const retry = list.querySelector('.messages-render-retry');
    assert.ok(retry, 'a fresh Retry replaces the clicked one');
    assert.equal(retry.disabled, false, 'Retry is usable after another failure');
    assert.equal(retry.getAttribute('aria-busy'), null, 'the busy state is cleared');
    assert.equal(list.querySelectorAll('.messages-render-error').length, 1, 'error states never stack');
    assert.equal(document.activeElement === retry, true, 'focus lands on the fresh Retry');

    restoreCreate();
    retry.click();
    assert.equal(list.querySelector('.messages-render-error'), null, 'success clears the boundary');
    assert.equal(list.querySelectorAll('.message').length, 2, 'the channel renders after retry');
});

test('Return goes back to the last good conversation, then home when none exists', () => {
    const list = seed();
    MessageUI.renderMessages(CHANNEL_A, handlers, true);
    breakCreate('broken');
    MessageUI.renderMessages(CHANNEL_B, handlers, true);
    restoreCreate();

    const calls = [];
    window.selectChannel = (id) => { calls.push(['channel', String(id)]); return Promise.resolve(); };
    window.selectServer = (id, autoSelect) => { calls.push(['server', String(id), autoSelect]); return Promise.resolve(); };

    list.querySelector('.messages-render-return').click();
    assert.deepEqual(calls[0], ['channel', CHANNEL_A], 'Return restores the last good view');

    MessageUI._lastGoodChannelId = null;
    breakCreate('broken again');
    MessageUI.renderMessages(CHANNEL_B, handlers, true);
    restoreCreate();
    list.querySelector('.messages-render-return').click();
    assert.deepEqual(calls[1], ['server', 'home', false], 'Return falls back to chat home');
});

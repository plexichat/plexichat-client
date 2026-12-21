// Message permalinks: the context menu copies a link, and opening that link
// selects the channel and jumps to the message. Ids stay strings so a 64-bit
// snowflake keeps its exact value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app/servers/s1/channels/c1?message=m1' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { buildMessageLink, parseLinkedMessageId } = await import(
    '../../src/js/modules/messages/message-link.js'
);

test('a server channel message link uses the channel route and message query', () => {
    const url = buildMessageLink(
        { id: '9007199254740993', channel_id: 'c1', server_id: 's1' },
        { origin: 'https://plexichat.example' },
    );
    assert.equal(url, 'https://plexichat.example/app/servers/s1/channels/c1?message=9007199254740993');
});

test('a direct message link uses the dm route when no server applies', () => {
    const dm = buildMessageLink({ id: 'm1', channel_id: 'd1' }, { origin: 'https://plexichat.example' });
    assert.equal(dm, 'https://plexichat.example/app/dms/d1?message=m1');
    const home = buildMessageLink(
        { id: 'm2', channel_id: 'd2' },
        { serverId: 'home', origin: 'https://plexichat.example' },
    );
    assert.equal(home, 'https://plexichat.example/app/dms/d2?message=m2');
});

test('link parts are percent-encoded and missing ids return an empty string', () => {
    const url = buildMessageLink(
        { id: 'm 1', channel_id: 'c/1' },
        { serverId: 's?1', origin: 'https://plexichat.example/' },
    );
    assert.equal(url, 'https://plexichat.example/app/servers/s%3F1/channels/c%2F1?message=m%201');
    assert.equal(buildMessageLink({ id: 'm1' }), '');
    assert.equal(buildMessageLink({ channel_id: 'c1' }), '');
});

test('the linked message id is parsed and oversized values are ignored', () => {
    assert.equal(parseLinkedMessageId('?message=42'), '42');
    assert.equal(parseLinkedMessageId('?foo=1&message=m%201'), 'm 1');
    assert.equal(parseLinkedMessageId('?foo=1'), null);
    assert.equal(parseLinkedMessageId(`?message=${'x'.repeat(257)}`), null);
});

// Context menu: the new item copies the built link and reports a failure when
// the link cannot be built.
const AppState = {
    currentUser: { id: 'me' },
    currentServer: { id: 'srv1' },
    currentChannel: { id: 'ch1' },
    messages: {},
};
globalThis.AppState = AppState;
window.AppState = AppState;

let shownItems = [];
window.ContextMenu = { show: (_x, _y, items) => { shownItems = items; } };
const copied = [];
let lastToast = null;
window.copyToClipboard = (text, successMessage) => {
    copied.push({ text, successMessage });
    return Promise.resolve(true);
};
window.showToast = (message, type) => { lastToast = `${type}:${message}`; };

const { MessageActions } = await import('../../src/js/modules/messages/message-actions.js');

function openMenu(message) {
    shownItems = [];
    copied.length = 0;
    lastToast = null;
    MessageActions.showMessageContextMenu({ preventDefault() {}, clientX: 10, clientY: 10 }, message);
    return shownItems;
}

test('the message context menu copies a shareable link', () => {
    const items = openMenu({ id: 'm1', channel_id: 'ch1', author_id: 'u1', content: 'hello' });
    const item = items.find((entry) => entry.action === 'copy-link');
    assert.ok(item, 'Copy Message Link item exists');
    assert.equal(item.label, 'Copy Message Link');
    item.handler();
    assert.equal(copied.length, 1);
    assert.equal(copied[0].text, 'https://plexichat.example/app/servers/srv1/channels/ch1?message=m1');
    assert.equal(copied[0].successMessage, 'Message link copied');
});

test('the context menu reports an error when no link can be built', () => {
    const items = openMenu({ id: 'm1', author_id: 'u1', content: 'hello' });
    const item = items.find((entry) => entry.action === 'copy-link');
    assert.ok(item, 'Copy Message Link item exists');
    const savedChannel = AppState.currentChannel;
    AppState.currentChannel = {};
    try {
        item.handler();
    } finally {
        AppState.currentChannel = savedChannel;
    }
    assert.equal(copied.length, 0);
    assert.equal(lastToast, 'error:Unable to create message link');
});

// Deep links: handleInitialRoute() reads ?message= and scrolls after the
// channel load resolves.
for (const id of ['content-title', 'welcome-screen', 'messages-list', 'message-input-container']) {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
}

const calls = [];
window.selectServer = async (serverId, autoSelectDefault = true) => { calls.push(`server:${serverId}:${autoSelectDefault}`); };
window.selectChannel = async (channelId) => { calls.push(`channel:${channelId}`); };
window.scrollToMessage = (messageId) => { calls.push(`scroll:${messageId}`); };
window.showToast = (message, type) => { lastToast = `${type}:${message}`; };

const { handleInitialRoute } = await import('../../src/js/app/lifecycle.js');

function reset(route, search = '?message=m1') {
    calls.length = 0;
    lastToast = null;
    AppState.servers = [{ id: 's1', name: 'Server One' }];
    AppState.channels = { s1: [{ id: 'c1', name: 'general', channel_type: 'text' }] };
    window.PLEXICHAT_INITIAL_ROUTE = route;
    window.history.replaceState({}, '', `${route.path}${search}`);
}

test('a message link opens the server channel and then jumps to the message', async () => {
    reset({ path: '/app/servers/s1/channels/c1', server_id: 's1', channel_id: 'c1' });
    await handleInitialRoute();
    assert.deepEqual(calls, ['server:s1:false', 'channel:c1', 'scroll:m1']);
});

test('a direct message link opens the dm channel and then jumps to the message', async () => {
    reset({ path: '/app/dms/dm1', channel_id: 'dm1' }, '?message=m2');
    await handleInitialRoute();
    assert.deepEqual(calls, ['server:home:true', 'channel:dm1', 'scroll:m2']);
});

test('a channel link without a message parameter scrolls nowhere', async () => {
    reset({ path: '/app/servers/s1/channels/c1', server_id: 's1', channel_id: 'c1' }, '');
    await handleInitialRoute();
    assert.deepEqual(calls, ['server:s1:false', 'channel:c1']);
});

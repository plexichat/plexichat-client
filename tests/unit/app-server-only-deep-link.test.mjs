// selectServer() pushes /app/servers/<id> when a server is opened without a
// channel, and users can share or reload that URL. handleInitialRoute() used to
// require a /channels/<id> segment before it would read the server id, so a
// server-only deep link fell through to autoOpenLastChat() and opened an
// unrelated conversation. Drive the real routing function with stubbed
// navigation seams and assert the URL wins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// The default (last-chat) branch writes these directly, so a regression fails
// on the assertion below instead of a null-dereference.
for (const id of ['content-title', 'welcome-screen', 'messages-list', 'message-input-container']) {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
}

const AppState = {
    servers: [{ id: 's1', name: 'Server One' }],
    channels: {},
    currentUser: { id: 'u1' },
    relationships: [{}],
    lastRead: {},
    unreadCounts: {},
};
globalThis.AppState = AppState;
window.AppState = AppState;

const calls = [];
let lastToast = null;
window.selectServer = async (id, autoSelectDefault = true) => {
    calls.push(`server:${id}:${autoSelectDefault}`);
};
window.selectChannel = async (id) => {
    calls.push(`channel:${id}`);
};
window.showToast = (message, type) => {
    lastToast = `${type}:${message}`;
};

const { handleInitialRoute } = await import('../../src/js/app/lifecycle.js');

function reset(route) {
    calls.length = 0;
    lastToast = null;
    localStorage.clear();
    AppState.channels = {};
    window.PLEXICHAT_INITIAL_ROUTE = route;
}

test('a server-only deep link opens that server instead of the last chat', async () => {
    reset({ path: '/app/servers/s1' });
    await handleInitialRoute();
    assert.deepEqual(calls, ['server:s1:false']);
});

test('a server and channel deep link still opens both', async () => {
    reset({ path: '/app/servers/s1/channels/c1' });
    AppState.channels = { s1: [{ id: 'c1', name: 'general', channel_type: 'text' }] };
    await handleInitialRoute();
    assert.deepEqual(calls, ['server:s1:false', 'channel:c1']);
});

test('an unknown channel id in the URL reports it and stays on the server', async () => {
    reset({ path: '/app/servers/s1/channels/missing' });
    AppState.channels = { s1: [{ id: 'c1', name: 'general', channel_type: 'text' }] };
    await handleInitialRoute();
    assert.deepEqual(calls, ['server:s1:false']);
    assert.equal(lastToast, 'error:Channel not found or you do not have access');
});

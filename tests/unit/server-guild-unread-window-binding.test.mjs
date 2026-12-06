// Regression: the guild unread ("activity") dot must be driven by the
// same activity map the server rail renders from.
//
// server-unread-create.js imports loadServers from ../server-ui.js, and
// evaluating server-ui.js installs ITS OWN window.markServerActivity /
// window.serverActivity / window.clearServerActivity backed by a private
// map. But window.renderServerList (bound by server-unread-create.js from
// parts/server-list.js) reads the parts map. So a gateway MESSAGE_CREATE
// -- which resolves markServerActivity through the window global in
// websocket-dispatch.js -- marked activity in a map nothing rendered
// from: the guild icon never gained its unread dot, and the
// account-switch clear (lifecycle.js -> window.clearServerActivity)
// cleared the wrong map, leaving the previous account's dots stale.
//
// server-unread-create.js now rebinds the trio to the shared parts
// implementations. Assert only scalar/boolean facts (identity, map
// membership, class/dot presence) -- no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.AppState = {
    unreadCounts: {},
    channels: {},
    servers: [],
    currentServer: null,
    currentUser: null,
    lastRead: {},
};

// Importing unread-create is what evaluates server-ui.js in the app graph
// (via its loadServers import) and then binds the window bridges.
await import('../../src/js/modules/servers/parts/server-unread-create.js');
const { serverActivity } = await import(
    '../../src/js/modules/servers/parts/server-list.js'
);
const settingsData = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

function addServerItem(id) {
    const item = document.createElement('div');
    item.className = 'server-item';
    item.setAttribute('data-server-id', id);
    document.body.appendChild(item);
    return item;
}

test('window activity bridges are the shared parts implementations', () => {
    assert.equal(window.serverActivity === serverActivity, true,
        'window.serverActivity must be the map renderServerList reads');
    assert.equal(window.markServerActivity === settingsData.markServerActivity, true,
        'window.markServerActivity must mark the shared map (and paint the dot)');
    assert.equal(window.clearServerActivity === settingsData.clearServerActivity, true,
        'window.clearServerActivity must clear the shared map');
});

test('a gateway-style global mark lights the guild unread dot', () => {
    window.clearServerActivity();
    const item = addServerItem('42');

    // websocket-dispatch.js resolves the bare global markServerActivity.
    window.markServerActivity('42', true);

    assert.equal(serverActivity.has('42'), true,
        'the shared map renderServerList reads must carry the marker');
    assert.equal(item.classList.contains('has-activity'), true,
        'the guild icon must gain the has-activity class');
    assert.equal(item.querySelector('.activity-dot') !== null, true,
        'the guild icon must gain an activity dot');

    window.markServerActivity('42', false);
    assert.equal(serverActivity.has('42'), false,
        'deactivating must drop the shared marker');
    assert.equal(item.querySelector('.activity-dot') === null, true,
        'deactivating must remove the dot');
    item.remove();
});

test('the account-switch clear drops markers from the shared map', () => {
    window.clearServerActivity();
    window.markServerActivity('user-a-server', true);
    assert.equal(serverActivity.has('user-a-server'), true, 'setup must mark activity');

    window.clearServerActivity();

    assert.equal(serverActivity.size === 0, true,
        'clearing must leave no markers for the next account');
    assert.equal(serverActivity.has('user-a-server'), false,
        'the previous account\'s marker must be gone');
});

test('a gateway flood cannot grow the shared map without bound', () => {
    window.clearServerActivity();
    const cap = settingsData.SERVER_ACTIVITY_CACHE_CAP;
    assert.equal(typeof cap === 'number' && cap > 0, true, 'a cap must be exported');

    const flood = cap + 64;
    for (let i = 0; i < flood; i += 1) {
        window.markServerActivity(`remote-${i}`, true);
    }

    assert.equal(serverActivity.size === cap, true,
        'the shared map must stop growing at the cap');
    assert.equal(serverActivity.has('remote-0'), false,
        'the oldest flooded id must be evicted');
    assert.equal(serverActivity.has(`remote-${flood - 1}`), true,
        'the most recent id must be retained');
    window.clearServerActivity();
});

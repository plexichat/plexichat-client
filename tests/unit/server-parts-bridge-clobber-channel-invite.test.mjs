// Regression: the server-rail channel/category names and the friend-invite
// usernames were interpolated into innerHTML through the mutable
// `window.escapeHtml` bridge published by ui/index.js. That bridge is a plain
// writable global: a later page script, a DOM-clobbering gadget, or a
// load-order race can replace it with an identity function, turning every one
// of those server-controlled fields into stored XSS. These renderers now use
// the statically imported helper from ui/sanitize.js. This test installs the
// identity clobber BEFORE importing them, so any renderer that still reads the
// bridge injects raw markup and fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// The tampered bridge: an identity function, exactly the clobber this
// regression guards against. Installed before the modules under test load.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
globalThis.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.escapeAttribute = identity;

// Globals the renderers resolve at call time.
globalThis.showElementLoading = () => {};
window.showElementLoading = globalThis.showElementLoading;
globalThis.getAvatarColor = () => '#336699';
globalThis.PlexiAPI = { baseUrl: 'https://plexichat.example/api' };

const XSS = '<img src=x onerror="globalThis.__pwned=1">';
const ATTR = 'a" onmouseover="globalThis.__pwnedAttr=1';

globalThis.AppState = {
    servers: [],
    channels: {},
    unreadCounts: {},
    currentChannel: null,
    currentServer: { id: 's1' },
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [
        { user_id: 'u1', status: 'friend', username: XSS, avatar_url: '' },
    ],
};

const { createChannelItem, renderChannelList } = await import(
    '../../src/js/modules/servers/parts/server-list.js'
);
const { loadFriendsForInvite } = await import(
    '../../src/js/modules/servers/parts/server-membership.js'
);

function assertNoMarkup(root) {
    assert.equal(globalThis.__pwned, undefined, 'no inline handler executed');
    assert.equal(globalThis.__pwnedAttr, undefined, 'no attribute handler executed');
    assert.equal(root.querySelector('img'), null, 'no img element injected');
}

test('the escape bridge is genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml(XSS), XSS, 'bridge returns raw markup');
    assert.equal(window.escapeAttribute(ATTR), ATTR, 'attribute bridge returns raw text');
    // A clobbered bridge really turns an innerHTML interpolation into live
    // markup, so the guards below would fail if a renderer still used it.
    const probe = document.createElement('div');
    probe.innerHTML = `<span>${window.escapeHtml(XSS)}</span>`;
    assert.ok(probe.querySelector('img'), 'raw markup becomes an element');
});

test('channel names cannot inject markup with clobbered bridges', () => {
    AppState.unreadCounts = {};
    const item = createChannelItem({ id: 'c1', name: XSS, channel_type: 'text' });
    assertNoMarkup(item);
    assert.match(item.querySelector('span')?.textContent || '', /<img/,
        'payload survives as literal text, not markup');
});

test('category names cannot inject markup with clobbered bridges', () => {
    const list = document.createElement('div');
    list.id = 'channel-list';
    document.body.appendChild(list);
    AppState.channels = {
        s1: [
            { id: 'cat1', name: XSS, channel_type: 'category' },
            { id: 'c1', name: 'general', channel_type: 'text', category_id: 'cat1' },
        ],
    };

    renderChannelList('s1');

    assertNoMarkup(list);
    const categories = [...list.querySelectorAll('.channel-category')];
    assert.ok(categories.some((c) => /<img/.test(c.textContent || '')),
        'hostile category name survives as literal text');
    list.remove();
});

test('friend invite usernames cannot inject markup with clobbered bridges', async () => {
    document.body.innerHTML = '<div id="friends-invite-list"></div>';

    await loadFriendsForInvite('s1');

    const list = document.getElementById('friends-invite-list');
    assertNoMarkup(list);
    const name = list.querySelector('.friend-invite-name');
    assert.match(name?.textContent || '', /<img/,
        'payload survives as literal text, not markup');
    assert.equal(name.querySelector('img'), null);
});

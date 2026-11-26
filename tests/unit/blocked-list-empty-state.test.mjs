// Usability regression: a sidebar with no blocked users must not leave the
// Blocked list blank with no explanation. The empty roster has to render an
// explanatory empty-state message so the user can tell "nobody blocked" from
// "still loading / broken".
//
// Assertions stay scalar/boolean (text, row counts) on purpose: this suite must
// never deep-diff happy-dom DOM graphs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// friends/index.js touches `document` at import time, so the happy-dom globals
// must exist first (same pattern as blocked-dm-filter.test.mjs).
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
// renderFriendsList() coalesces rebuilds into one per frame; run the callback
// synchronously so these assertions inspect a fully rendered sidebar. The
// helper clears its frame handle inside the callback, so return null to leave
// that handle clear for the next render.
globalThis.requestAnimationFrame = (callback) => { callback(); return null; };

window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => {};
globalThis.getCachedRelationships = async () => [];
globalThis.cacheRelationships = async () => {};
globalThis.getAvatarColor = () => '#000';
globalThis.getAvatarInitials = (n) => String(n).charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.loadUserInfo = () => {};
globalThis.AppState = {
    relationships: [],
    dmChannels: [],
    currentUser: { id: 'me', username: 'me' },
    currentServer: null,
    currentChannel: null,
};
globalThis.PlexiAPI = {
    getRelationships: async () => [],
    getDMChannels: async () => [],
};

const { renderFriendsList } = await import('../../src/js/friends/index.js');

const EMPTY_TEXT = 'No blocked users';

function setup(relationships, dmChannels = []) {
    document.body.innerHTML = '<div id="channel-list"></div>';
    globalThis.AppState.relationships = relationships;
    globalThis.AppState.dmChannels = dmChannels;
    renderFriendsList();
    return document.getElementById('channel-list');
}

test('an empty blocked list shows an empty-state message, not a blank section', () => {
    const list = setup([], []);
    const text = String(list.textContent);
    assert.equal(
        text.includes(EMPTY_TEXT),
        true,
        `empty blocked list must explain itself, got: ${JSON.stringify(text)}`,
    );
    assert.equal(list.querySelectorAll('.unblock-btn').length, 0, 'no phantom blocked rows');
});

test('the blocked empty-state follows the current roster, with no cross-account leakage', () => {
    let list = setup([], []);
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), true, 'no blocks -> empty state');

    list = setup([{ user_id: 'b1', username: 'blockedOne', status: 'blocked' }], []);
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), false, 'one block -> no empty state');
    assert.equal(
        list.querySelectorAll('.friend-item[data-user-id="b1"]').length,
        1,
        'blocked row renders',
    );

    list = setup([], []);
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), true, 'empty again -> empty state');
    assert.equal(list.querySelectorAll('.unblock-btn').length, 0, 'no stale blocked row survives');
});

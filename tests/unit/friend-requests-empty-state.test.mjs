// Usability regression: an empty pending friend-requests list must not leave the
// Incoming/Outgoing Requests area blank with no explanation. The empty roster
// has to render an explanatory empty-state message so the user can tell
// "no pending requests" from "still loading / broken".
//
// Assertions stay scalar/boolean (text, row counts) on purpose: this suite must
// never deep-diff happy-dom DOM graphs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// friends/index.js touches `document` at import time, so the happy-dom globals
// must exist first (same pattern as blocked-list-empty-state.test.mjs).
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

const EMPTY_TEXT = 'No pending friend requests';

function setup(relationships, dmChannels = []) {
    document.body.innerHTML = '<div id="channel-list"></div>';
    globalThis.AppState.relationships = relationships;
    globalThis.AppState.dmChannels = dmChannels;
    renderFriendsList();
    return document.getElementById('channel-list');
}

test('an empty pending-requests list shows an empty-state message, not a blank section', () => {
    const list = setup([], []);
    const text = String(list.textContent);
    assert.equal(
        text.includes(EMPTY_TEXT),
        true,
        `empty pending-requests list must explain itself, got: ${JSON.stringify(text)}`,
    );
    assert.equal(list.querySelectorAll('.friend-request').length, 0, 'no phantom request rows');
});

test('the pending-requests empty-state follows the current roster, with no cross-account leakage', () => {
    let list = setup([], []);
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), true, 'no requests -> empty state');

    list = setup([{ user_id: 'r1', username: 'requester', status: 'pending_incoming' }], []);
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), false, 'one request -> no empty state');
    assert.equal(
        list.querySelectorAll('.friend-item.friend-request[data-user-id="r1"]').length,
        1,
        'incoming request row renders',
    );

    list = setup([], []);
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), true, 'empty again -> empty state');
    assert.equal(list.querySelectorAll('.friend-request').length, 0, 'no stale request row survives');
});

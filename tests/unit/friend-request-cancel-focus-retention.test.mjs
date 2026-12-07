// Regression: cancelling an outgoing friend request rebuilds #channel-list via
// loadFriendsList(), which detaches the focused "Cancel" button. Focus must land
// on the cancel button in the row that slid into the removed slot (or on the
// list container when none remain), never on <body>. Mirrors the N2124
// refocusBotAction fix for server bot actions. Scalar/boolean assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
// A synchronous frame shim keeps the post-rebuild refocus deterministic in
// this isolated node test; production renderFriendsList() also schedules on
// requestAnimationFrame, so the refocus callback runs after the rebuild.
globalThis.requestAnimationFrame = (cb) => { cb(Date.now()); return 1; };
globalThis.cancelAnimationFrame = () => {};

window.showToast = () => {};
globalThis.showToast = window.showToast;

const state = { currentUser: { id: 'acct-1' }, relationships: [], dmChannels: [] };
globalThis.AppState = state;
window.AppState = state;

const { cancelFriendRequest } = await import('../../src/js/friends/actions/requests.js');

let relationships = [];
function render() {
    const list = document.getElementById('channel-list');
    if (!list) return;
    list.innerHTML = '';
    for (const rel of relationships) {
        const item = document.createElement('div');
        item.className = 'friend-item';
        item.dataset.userId = rel.user_id;
        item.innerHTML =
            '<button class="icon-btn cancel-btn" title="Cancel Request" aria-label="Cancel request">x</button>';
        item.querySelector('.cancel-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            cancelFriendRequest(rel.user_id);
        });
        list.appendChild(item);
    }
}

// Install/override the bridges after import (friends/index.js sets defaults at
// import time). The rebuild is synchronous here; loadRelationships drops the
// cancelled row so render() reproduces the detaching of the focused button.
window.loadRelationships = async () => {
    state.relationships = relationships.map((r) => ({ ...r }));
};
window.renderFriendsList = render;

globalThis.PlexiAPI = {
    removeRelationship: async (userId) => {
        relationships = relationships.filter((r) => String(r.user_id) !== String(userId));
        return {};
    },
    getDMChannels: async () => [],
};
window.PlexiAPI = globalThis.PlexiAPI;

const INITIAL = () => [
    { user_id: 'u1', username: 'One', status: 'pending_outgoing' },
    { user_id: 'u2', username: 'Two', status: 'pending_outgoing' },
];

function setup(onlyOne = false) {
    document.body.innerHTML = '<div id="channel-list"></div>';
    relationships = INITIAL();
    if (onlyOne) relationships = relationships.slice(0, 1);
    render();
}

function buttons() {
    return document.querySelectorAll('#channel-list .cancel-btn');
}

const settle = () => new Promise((r) => setImmediate(r));

test('cancelling the focused outgoing request moves focus to the replacement row, not <body>', async () => {
    setup();
    assert.equal(buttons().length, 2, 'two cancel buttons render');

    const first = buttons()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first cancel button focused before cancellation');

    first.click();
    await settle();
    await settle();
    await settle();

    assert.equal(buttons().length, 1, 'one outgoing request remains after cancellation');
    assert.equal(document.activeElement === buttons()[0], true,
        'focus moved to the remaining cancel button instead of <body>');
});

test('cancelling the last focused outgoing request moves focus to the list container, not <body>', async () => {
    setup(true);
    assert.equal(buttons().length, 1, 'one cancel button renders');

    const only = buttons()[0];
    only.focus();
    assert.equal(document.activeElement === only, true, 'cancel button focused before cancellation');

    only.click();
    await settle();
    await settle();
    await settle();

    const list = document.getElementById('channel-list');
    assert.equal(buttons().length, 0, 'no outgoing request rows remain');
    assert.equal(document.activeElement === list, true,
        'focus moved to the list container instead of <body>');
    assert.equal(list.getAttribute('tabindex'), '-1', 'list is a focus stop');
});

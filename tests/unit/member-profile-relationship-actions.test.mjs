// Regression: showMemberProfile() (the profile sheet opened from the member
// list, a message author or an avatar) shares #user-profile-modal with the
// friends profile sheet, but its action area only knew "self" and "friend".
// A blocked user was offered Message and Add Friend, and an already-pending
// request was offered Add Friend again -- re-rendering the friend action
// while one was in flight. Only actions the viewer may actually take for
// this relationship may render, and a pending request is never re-offered.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
window.renderAvatar = () => {};
window.copyToClipboard = () => {};

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';

globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    async getUser(userId) { return { id: userId, username: 'other' }; },
    async getPresence() { return { status: 'online' }; },
};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/members.js');

function mountModal() {
    document.body.innerHTML = `
        <div id="user-profile-modal">
            <div id="profile-avatar"></div>
            <div id="profile-presence-dot"></div>
            <div id="profile-username"></div>
            <div id="profile-user-id"></div>
            <div id="profile-status"></div>
            <div id="profile-created-at"></div>
            <div id="profile-badges"></div>
            <div id="profile-actions"></div>
        </div>
    `;
}

function actionIds() {
    return [...document.querySelectorAll('#profile-actions button')].map((b) => b.id);
}

async function openProfile({ relationship = null, userId = OTHER } = {}) {
    mountModal();
    globalThis.AppState.relationships = relationship ? [relationship] : [];
    await window.showMemberProfile({ user_id: userId, id: userId });
}

test('a blocked member is offered Unblock, never Message or Add Friend', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'blocked' } });
    assert.deepEqual(actionIds(), ['profile-unblock-btn', 'profile-copy-id-btn']);
});

test('an outgoing request is not re-offered while it is pending', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'pending_outgoing' } });
    assert.deepEqual(actionIds(), ['profile-cancel-btn', 'profile-copy-id-btn']);
    assert.equal(
        document.querySelectorAll('#profile-actions #profile-add-friend-btn').length,
        0,
        'Add Friend must not render while a request is pending',
    );
});

test('an incoming request offers accept and decline', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'pending_incoming' } });
    assert.deepEqual(actionIds(), [
        'profile-accept-btn',
        'profile-decline-btn',
        'profile-copy-id-btn',
    ]);
});

test('a friend is not offered Add Friend again', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'friend' } });
    assert.deepEqual(actionIds(), ['profile-message-btn', 'profile-copy-id-btn']);
});

test('a stranger still offers Message and Add Friend', async () => {
    await openProfile();
    assert.deepEqual(actionIds(), [
        'profile-message-btn',
        'profile-add-friend-btn',
        'profile-copy-id-btn',
    ]);
});

test('your own member profile shows the self label and no actions', async () => {
    await openProfile({ userId: ME });
    assert.deepEqual(actionIds(), []);
    assert.match(
        document.getElementById('profile-actions').textContent,
        /This is you/,
    );
});

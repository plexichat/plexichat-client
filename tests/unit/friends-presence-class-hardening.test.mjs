import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Presence status is supplied by the peers themselves (they control their own
// presence) and arrives over the gateway / REST. The sidebar list builders
// whitelist it with safePresence(); the live-update and profile sinks used to
// interpolate the raw string into a CSS class name. Even though className is a
// DOM property, an unvalidated value lets a peer inject arbitrary classes and
// spoof UI state. Pin every one of those sinks to the whitelist.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.escapeCssSelector = (v) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
globalThis.cacheRelationships = () => {};
globalThis.AppState = {
    currentUser: { id: '1', username: 'me' },
    relationships: [],
    members: {},
    dmChannels: [],
    currentServer: null,
    currentChannel: null,
};
window.showToast = () => {};
window.openModal = () => {};
window.closeModal = () => {};
window.renderAvatar = () => {};
window.renderInlineLoading = (message) => `<span class="spinner"></span>${message}`;

const USER = { id: '2', username: 'other', created_at: 1704067200000 };
globalThis.PlexiAPI = {
    getUser: async () => ({ ...USER }),
    getPresence: async () => ({ status: 'online' }),
};

const friends = await import('../../src/js/friends/index.js');

const HOSTILE = 'online" onmouseover="alert(1)';

function presenceDom() {
    document.body.innerHTML = `
        <div id="user-panel"><span class="presence-dot online"></span></div>
        <span id="user-presence-dot" class="presence-dot online"></span>
        <div class="friend-item" data-user-id="2">
            <span class="presence-dot online"></span>
            <span class="friend-status">Online</span>
        </div>
        <div class="member-item" data-user-id="2">
            <span class="presence-dot online"></span>
        </div>
    `;
}

test('gateway presence updates whitelist the friend and member dots', () => {
    presenceDom();
    friends.handlePresenceUpdate({ user_id: '2', status: HOSTILE, custom_status: null });

    const friendDot = document.querySelector('.friend-item .presence-dot');
    assert.equal(friendDot.className, 'presence-dot offline');
});

test('self presence updates whitelist the header and panel dots', () => {
    presenceDom();
    friends.handlePresenceUpdate({ user_id: '1', status: HOSTILE, custom_status: null });

    assert.equal(
        document.querySelector('#user-panel .presence-dot').className,
        'presence-dot offline',
    );
    assert.equal(
        document.getElementById('user-presence-dot').className,
        'presence-dot offline',
    );
});

test('the lightweight presence helpers whitelist their status argument', () => {
    presenceDom();
    friends.updateFriendPresence('2', HOSTILE);
    assert.equal(document.querySelector('.friend-item .presence-dot').className, 'presence-dot offline');
    assert.equal(document.querySelector('.member-item .presence-dot').className, 'presence-dot offline');

    document.querySelector('.member-item .presence-dot').className = 'presence-dot online';
    friends.updateMemberPresenceInPlace('2', HOSTILE);
    assert.equal(document.querySelector('.member-item .presence-dot').className, 'presence-dot offline');
});

test('a known status still renders its whitelisted class', () => {
    presenceDom();
    friends.updateFriendPresence('2', 'idle');
    assert.equal(document.querySelector('.friend-item .presence-dot').className, 'presence-dot idle');
});

test('the profile modal whitelist presence before building class names', async () => {
    document.body.innerHTML = `
        <div id="user-profile-modal">
            <div id="profile-username"></div>
            <div id="profile-user-id"></div>
            <div id="profile-avatar"></div>
            <div id="profile-presence-dot"></div>
            <div id="profile-status"></div>
            <div id="profile-created-at"></div>
            <div id="profile-actions"></div>
        </div>
    `;
    globalThis.PlexiAPI.getPresence = async () => ({ status: HOSTILE, custom_status: null });
    AppState.relationships = [];

    await friends.showUserProfile('2');

    assert.equal(
        document.getElementById('profile-presence-dot').className,
        'profile-presence-dot offline',
    );
    assert.equal(
        document.getElementById('profile-status').className,
        'profile-status offline',
    );
});

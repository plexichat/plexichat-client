/**
 * A custom status is a text + at most one emoji pair. The emoji rides the
 * same presence payload as the text (`custom_emoji`), so every status line
 * that renders the text must render the emoji beside it - and drop it again
 * when the status is cleared, without a reload.
 *
 * Assertions stay scalar/boolean only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.escapeCssSelector = (v) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
globalThis.cacheRelationships = () => {};
globalThis.safePresence = (status) =>
    ['online', 'idle', 'dnd', 'invisible', 'offline'].includes(status) ? status : 'offline';
globalThis.setFriendPresenceDotAccessibleName = () => {};
globalThis.updateUserPanel = () => {};
globalThis.handlePresenceUpdate = () => {};
globalThis.AppState = {
    currentUser: { id: '1', username: 'me' },
    relationships: [],
    members: {},
    dmChannels: [],
    currentServer: null,
    currentChannel: null,
};
window.AppState = globalThis.AppState;
window.showToast = () => {};
window.openModal = () => {};
window.closeModal = () => {};
window.renderAvatar = () => {};
window.renderFriendsList = () => {};
window.renderInlineLoading = (message) => `<span class="spinner"></span>${message}`;

globalThis.PlexiAPI = {
    getUser: async () => ({ id: '2', username: 'other', created_at: 1704067200000 }),
    getPresence: async () => ({
        status: 'online',
        custom_status: 'Working',
        custom_emoji: '💻',
    }),
};

const friends = await import('../../src/js/friends/index.js');
const { handleGatewayDispatch } = await import('../../src/js/websocket-dispatch.js');

function presenceDom() {
    document.body.innerHTML = `
        <div id="user-panel"><span class="presence-dot online"></span></div>
        <span id="user-presence-dot" class="presence-dot online"></span>
        <span id="status-display"></span>
        <div class="friend-item" data-user-id="2">
            <span class="presence-dot online"></span>
            <span class="friend-status">Online</span>
        </div>
    `;
}

test('formatStatusText renders the emoji beside text or the presence label', () => {
    assert.equal(friends.formatStatusText('online', 'Working', '💻'), '💻 Working');
    assert.equal(friends.formatStatusText('online', null, '🔥'), '🔥 Online',
        'an emoji-only status still shows the presence label');
    assert.equal(friends.formatStatusText('idle', null, null), 'Away');
    assert.equal(friends.formatStatusText('online', 'Working', null), 'Working');
    assert.equal(friends.formatStatusText('online', null, '  '), 'Online',
        'a blank emoji is ignored');
    assert.equal(friends.formatStatusText('online', null, 42), 'Online',
        'a non-string emoji is ignored, never stringified');
});

test('a self presence update shows the emoji and clears it in place', () => {
    presenceDom();
    friends.handlePresenceUpdate({
        user_id: '1',
        status: 'online',
        custom_status: 'Working',
        custom_emoji: '💻',
    });
    assert.equal(document.getElementById('status-display').textContent, '💻 Working');

    friends.handlePresenceUpdate({
        user_id: '1',
        status: 'online',
        custom_status: null,
        custom_emoji: null,
    });
    assert.equal(document.getElementById('status-display').textContent, 'Online',
        'clearing the status restores the presence label without a reload');
});

test('a friend presence update carries the emoji into the friends list', () => {
    presenceDom();
    friends.handlePresenceUpdate({
        user_id: '2',
        status: 'dnd',
        custom_status: 'In a meeting',
        custom_emoji: '📋',
    });
    assert.equal(
        document.querySelector('.friend-item .friend-status').textContent,
        '📋 In a meeting',
    );

    friends.handlePresenceUpdate({
        user_id: '2',
        status: 'dnd',
        custom_status: null,
        custom_emoji: null,
    });
    assert.equal(
        document.querySelector('.friend-item .friend-status').textContent,
        'Busy',
    );
});

test('the PRESENCE_UPDATE dispatcher carries and clears the emoji in the user panel', () => {
    presenceDom();
    globalThis.handlePresenceUpdate = () => {};

    handleGatewayDispatch({}, 'PRESENCE_UPDATE', {
        user_id: '1',
        status: 'online',
        custom_status: 'Working',
        custom_emoji: '💻',
    });
    assert.equal(document.getElementById('status-display').textContent, '💻 Working');

    handleGatewayDispatch({}, 'PRESENCE_UPDATE', {
        user_id: '1',
        status: 'idle',
        custom_status: null,
        custom_emoji: null,
    });
    assert.equal(document.getElementById('status-display').textContent, 'Away');
});

test('the user panel shows the cached custom status emoji on load', async () => {
    document.body.innerHTML = `
        <div id="user-avatar"></div>
        <span id="username-display"></span>
        <span id="status-display"></span>
        <div id="user-presence-dot" class="presence-dot online"></div>
        <div id="user-panel"></div>
    `;
    localStorage.clear();
    AppState.currentUser = {
        id: '1',
        username: 'me',
        custom_status: 'Working',
        custom_emoji: '💻',
    };
    const { updateUserPanel } = await import('../../src/js/app/user-panel.js');

    await updateUserPanel();
    assert.equal(document.getElementById('status-display').textContent, '💻 Working');

    AppState.currentUser = { id: '1', username: 'me' };
    await updateUserPanel();
    assert.equal(document.getElementById('status-display').textContent, 'Online',
        'no cached custom status means the presence label');
});

test('the user profile shows the emoji beside the status text', async () => {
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
    AppState.relationships = [];

    await friends.showUserProfile('2');

    assert.equal(document.getElementById('profile-status').textContent, '💻 Working');
});

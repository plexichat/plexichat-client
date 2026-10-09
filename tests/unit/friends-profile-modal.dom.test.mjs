import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// friends/index.js touches `document` at import time, so the happy-dom
// globals must exist first (same pattern as blocked-dm-filter).
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Stub the browser/app globals the profile flow reads.
window.openModal = () => {};
window.closeModal = () => {};
window.showToast = () => {};
window.renderAvatar = (element) => { element.dataset.avatarDrawn = '1'; };
window.renderInlineLoading = (message) => `<span class="spinner"></span>${message}`;

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';

globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};

const MODAL_HTML = `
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

globalThis.PlexiAPI = {};

const { showUserProfile } = await import('../../src/js/friends/index.js');

// The user the modal will load. created_at is Unix milliseconds, as the REST
// API serves it (2024-01-01T00:00:00Z).
const USER = {
    id: OTHER,
    username: 'other',
    avatar_url: null,
    created_at: 1704067200000,
};

function actionIds() {
    return [...document.querySelectorAll('#profile-actions button')].map((b) => b.id);
}

async function openProfile({ relationship = null, presence = { status: 'online' }, user = USER } = {}) {
    document.body.innerHTML = MODAL_HTML;
    globalThis.AppState.relationships = relationship ? [relationship] : [];
    globalThis.PlexiAPI.getUser = async () => ({ ...user });
    globalThis.PlexiAPI.getPresence = async () => presence;
    await showUserProfile(OTHER);
}

test('the profile modal fills in the user fields', async () => {
    await openProfile();
    assert.equal(document.getElementById('profile-username').textContent, 'other');
    assert.equal(document.getElementById('profile-user-id').textContent, `ID: ${OTHER}`);
    // The timestamp is milliseconds: a seconds reading would render 1970.
    const created = document.getElementById('profile-created-at').textContent;
    assert.match(created, /2024/, `expected the 2024 date, got "${created}"`);
    assert.doesNotMatch(created, /1970/);
});

test('the profile modal renders a numeric-string created_at', async () => {
    // The payload may carry String(created_at): new Date('1704067200000')
    // is Invalid Date while new Date(1704067200000) is valid.
    await openProfile({ user: { ...USER, created_at: String(USER.created_at) } });
    const created = document.getElementById('profile-created-at').textContent;
    assert.match(created, /2024/, `expected the 2024 date, got "${created}"`);
    assert.doesNotMatch(created, /Invalid Date/);
});

test('the profile modal renders a legacy seconds created_at', async () => {
    await openProfile({
        user: { ...USER, created_at: Math.floor(USER.created_at / 1000) },
    });
    const created = document.getElementById('profile-created-at').textContent;
    assert.match(created, /2024/, `expected the 2024 date, got "${created}"`);
    assert.doesNotMatch(created, /1970/);
});

test('the profile modal reflects presence', async () => {
    await openProfile({ presence: { status: 'dnd' } });
    assert.match(document.getElementById('profile-presence-dot').className, /dnd/);
    assert.equal(document.getElementById('profile-status').textContent, 'Busy');
});

test('a friend relationship offers message, remove and report', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'friend' } });
    assert.deepEqual(actionIds(), [
        'profile-dm-btn',
        'profile-remove-btn',
        'profile-report-btn',
    ]);
});

test('an incoming request offers accept and decline', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'pending_incoming' } });
    assert.deepEqual(actionIds(), ['profile-accept-btn', 'profile-decline-btn']);
});

test('an outgoing request offers cancel', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'pending_outgoing' } });
    assert.deepEqual(actionIds(), ['profile-cancel-btn']);
});

test('a blocked relationship offers unblock only', async () => {
    await openProfile({ relationship: { user_id: OTHER, status: 'blocked' } });
    assert.deepEqual(actionIds(), ['profile-unblock-btn']);
});

test('a stranger offers add, block and report', async () => {
    await openProfile();
    assert.deepEqual(actionIds(), [
        'profile-add-btn',
        'profile-block-btn',
        'profile-report-btn',
    ]);
});

test('your own profile shows the self label and no actions', async () => {
    document.body.innerHTML = MODAL_HTML;
    globalThis.AppState.relationships = [];
    globalThis.PlexiAPI.getUser = async () => ({ ...USER, id: ME, username: 'me' });
    globalThis.PlexiAPI.getPresence = async () => ({ status: 'online' });
    await showUserProfile(ME);
    assert.equal(actionIds().length, 0);
    assert.match(
        document.getElementById('profile-actions').textContent,
        /This is you/,
    );
});

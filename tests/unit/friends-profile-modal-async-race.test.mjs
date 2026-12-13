// Regression: showUserProfile() reuses one #user-profile-modal element, but
// every open runs its own getUser/getPresence/getUserProfile requests. With no
// ordering guard, a slow response for the previously viewed user resolved
// after a newer profile had already painted and overwrote its name, id,
// presence and action buttons (and restarted the previous user's local-time
// refresh). A stale *failure* was worse: it closed the modal that now showed
// the newer user. Only the newest open may apply its response.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const toasts = [];
let closeCalls = 0;
window.showToast = (message) => { toasts.push(message); };
window.renderAvatar = () => {};
window.renderInlineLoading = (message) => `<span class="spinner"></span>${message}`;

const ME = '1000000000000000001';
const FIRST = '1000000000000000002';
const SECOND = '1000000000000000003';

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

// The import chain reaches ui/modal.js, which publishes the real helpers onto
// window. Replace them after the import so the test observes calls itself.
window.openModal = () => {};
window.closeModal = () => { closeCalls += 1; };

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

// getUser requests in call order, each resolvable independently.
let userRequests = [];
globalThis.PlexiAPI.getUser = (id) => {
    const d = deferred();
    userRequests.push({ id, ...d });
    return d.promise;
};
globalThis.PlexiAPI.getPresence = async () => ({ status: 'online' });

function reset() {
    document.body.innerHTML = MODAL_HTML;
    userRequests = [];
    toasts.length = 0;
    closeCalls = 0;
    globalThis.AppState.relationships = [{ user_id: SECOND, status: 'friend' }];
}

test('a slow response for an older profile cannot overwrite the newer one', async () => {
    reset();

    const first = showUserProfile(FIRST);
    const second = showUserProfile(SECOND);
    assert.equal(userRequests.length, 2, 'two opens issue two loads');

    // The newer (second) profile resolves first.
    userRequests[1].resolve({ id: SECOND, username: 'second' });
    await second;
    assert.equal(document.getElementById('profile-username').textContent, 'second');

    // The older (first) response arrives last: it must be ignored.
    userRequests[0].resolve({ id: FIRST, username: 'first' });
    await first;

    assert.equal(
        document.getElementById('profile-username').textContent,
        'second',
        'a stale response must not repaint the newer profile name',
    );
    assert.equal(
        document.getElementById('profile-user-id').textContent,
        `ID: ${SECOND}`,
        'a stale response must not repaint the newer profile id',
    );
    // relationships say SECOND is a friend, FIRST is not: the actions menu
    // must still describe the user on screen.
    assert.ok(
        document.getElementById('profile-dm-btn'),
        'the newer profile actions must survive the stale response',
    );
});

test('a stale error response cannot close the modal showing a newer profile', async () => {
    reset();

    const first = showUserProfile(FIRST);
    const second = showUserProfile(SECOND);
    userRequests[1].resolve({ id: SECOND, username: 'second' });
    await second;

    userRequests[0].resolve({ error: { message: 'boom' } });
    await first;

    assert.equal(closeCalls, 0, 'a stale failure must not close the newer profile');
    assert.equal(
        document.getElementById('profile-username').textContent,
        'second',
        'the newer profile stays on screen',
    );
    assert.deepEqual(toasts, [], 'a stale failure must not toast over the newer profile');
});

// Regression: showMemberProfile() reuses one #user-profile-modal element, but
// the "Joined" value was written only when the fetched user payload carried a
// created_at. A later open for a user whose payload omits it (failed/partial
// getUser, or a field withheld by the server) therefore kept displaying the
// previously viewed user's join date as if it belonged to the new profile.
// The field is now cleared before every render.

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

const ME = '1000000000000000001';
const FIRST = '1000000000000000002';
const SECOND = '1000000000000000003';

globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};
window.AppState = globalThis.AppState;

// The payload the "server" answers getUser() with for the next open.
let userPayload = { id: FIRST, username: 'first' };
globalThis.PlexiAPI = {
    async getUser() {
        return { ...userPayload };
    },
    async getPresence() {
        return { status: 'online' };
    },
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

test('a profile with created_at still renders its join date', async () => {
    mountModal();
    userPayload = { id: FIRST, username: 'first', created_at: 1704067200000 };

    await window.showMemberProfile({ user_id: FIRST, id: FIRST });

    const created = document.getElementById('profile-created-at').textContent;
    assert.match(created, /2024/, `expected the 2024 date, got "${created}"`);
});

test('reopening for a user without created_at clears the previous join date', async () => {
    mountModal();
    userPayload = { id: FIRST, username: 'first', created_at: 1704067200000 };
    await window.showMemberProfile({ user_id: FIRST, id: FIRST });

    userPayload = { id: SECOND, username: 'second' };
    await window.showMemberProfile({ user_id: SECOND, id: SECOND });

    // The rest of the sheet did repaint for the second user...
    assert.equal(document.getElementById('profile-username').textContent, 'second');
    // ...so the join date must not still describe the first one.
    assert.equal(
        document.getElementById('profile-created-at').textContent,
        '',
        'the previous user\'s join date must not survive the reopen',
    );
});

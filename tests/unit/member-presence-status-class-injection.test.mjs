// Regression: presence status is server-controlled (REST getPresence and
// gateway presence events). showMemberProfile interpolated it raw into two
// `className` assignments, so a value such as "online hidden admin-badge"
// injected arbitrary CSS classes into the profile sheet, allowing a hostile or
// compromised server to restyle/hide security-relevant UI (CSS injection /
// UI redressing). The value is now restricted to the four known presence
// tokens; anything else degrades to "offline", matching the member list.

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
const OTHER = '1000000000000000002';

globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};

// The hostile value the "server" returns for the viewed member's presence.
let presenceStatus = 'online hidden injected-class';
globalThis.PlexiAPI = {
    async getUser() {
        return { id: OTHER, username: 'victim' };
    },
    async getPresence() {
        return { status: presenceStatus };
    },
};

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

test('normalizePresenceStatus only allows known tokens', () => {
    for (const token of ['online', 'idle', 'dnd', 'offline']) {
        assert.equal(window.normalizePresenceStatus(token), token);
    }
    for (const hostile of [
        'online hidden injected-class',
        'dnd" onclick="alert(1)',
        '__proto__',
        '',
        undefined,
        null,
        42,
    ]) {
        assert.equal(window.normalizePresenceStatus(hostile), 'offline',
            `${String(hostile)} must degrade to offline`);
    }
});

test('a hostile server status cannot inject CSS classes into the profile sheet', async () => {
    presenceStatus = 'online hidden injected-class';
    mountModal();

    await window.showMemberProfile({ user_id: OTHER, id: OTHER });

    const dot = document.getElementById('profile-presence-dot');
    const statusEl = document.getElementById('profile-status');
    assert.equal(dot.className, 'profile-presence-dot offline',
        'no attacker-chosen classes may ride on the presence dot');
    assert.equal(statusEl.className, 'profile-status offline',
        'no attacker-chosen classes may ride on the status label');
    assert.ok(!dot.classList.contains('hidden'));
    assert.ok(!dot.classList.contains('injected-class'));
});

test('legitimate presence statuses still render their own class', async () => {
    presenceStatus = 'dnd';
    mountModal();

    await window.showMemberProfile({ user_id: OTHER, id: OTHER });

    assert.equal(document.getElementById('profile-presence-dot').className, 'profile-presence-dot dnd');
    assert.equal(document.getElementById('profile-status').className, 'profile-status dnd');
});

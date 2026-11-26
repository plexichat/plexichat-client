// Regression: showMemberProfile interpolated a server-provided badge `icon`
// as raw HTML. Backend BadgeInfo documents the icon as "Icon name or URL"
// (every value it emits is an emoji), but members.js rendered
// `${info.icon}` straight into badgesEl.innerHTML for any badge object not in
// its hardcoded BADGE_MAP -- so a malicious/compromised server answering
// getUser/getMyFeatures with `icon: '<img src=x onerror=...>'` got stored XSS
// on every profile view. Server icons are now escaped text (emoji render
// unchanged); only the hardcoded map entries keep their markup.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Install the real escapers behind the same bridges production uses.
const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;

window.renderAvatar = () => {};

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};

globalThis.PlexiAPI = {
    async getUser() {
        return {
            badges: [
                // Unknown object badge with a hostile icon: must go inert.
                { name: 'evil_custom', display_name: 'Evil', icon: PAYLOAD, color: '#ff0000' },
                // Unknown object badge with a legit emoji icon: must render.
                { name: 'future_badge', display_name: 'Future', icon: '🧪', color: '#9333ea' },
                // Known badge: keeps its hardcoded markup.
                'staff',
            ],
        };
    },
    async getPresence() {
        return { status: 'online' };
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
    return document.getElementById('profile-badges');
}

test('a hostile server badge icon is rendered as inert text, not HTML', async () => {
    const badgesEl = mountModal();

    await window.showMemberProfile({ user_id: OTHER, id: OTHER });

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    assert.equal(badgesEl.querySelector('img'), null, 'payload must not become an element');
    const icons = [...badgesEl.querySelectorAll('.badge-icon')];
    assert.equal(icons.length, 3);
    assert.equal(icons[0].textContent, PAYLOAD);
});

test('legit badge icons still render: emoji as text, known badges as markup', async () => {
    const badgesEl = mountModal();

    await window.showMemberProfile({ user_id: OTHER, id: OTHER });

    const icons = [...badgesEl.querySelectorAll('.badge-icon')];
    assert.equal(icons[1].textContent, '🧪');
    assert.ok(icons[2].querySelector('i.ph-lightning'), 'known staff badge keeps its icon markup');
});

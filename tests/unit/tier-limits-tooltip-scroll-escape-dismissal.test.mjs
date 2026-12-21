// Regression after the tier-limits tooltip's clamp / Escape / scroll logic was
// consolidated onto the shared helpers in ui/tooltip.js: the bubble must keep
// its structured HTML rendering and must still dismiss on both a viewport
// scroll and a document-level Escape.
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
window.showToast = () => {};

const USER = '1000000000000000002';
globalThis.AppState = { currentUser: { id: 'me', username: 'me' }, relationships: [] };
globalThis.PlexiAPI = {
    async getUser() {
        return {
            features: {
                tier: 'Plus',
                badges: [{ name: 'plus', display_name: 'Plus', color: '#ff0000' }],
                tier_limits: { max_servers: 12 },
            },
        };
    },
    async getPresence() {
        return { status: 'online' };
    },
};

await import('../../src/js/members.js');

const MODAL = `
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

// openModal() focuses the badge, which opens the tooltip during setup; close it
// first so each test starts from a genuine at-rest state.
async function badgeAtRest() {
    document.body.innerHTML = MODAL;
    await window.showMemberProfile({ user_id: USER, id: USER });
    const badge = document.querySelector('.profile-badge');
    assert.equal(badge !== null, true, 'badge rendered');
    badge.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true, 'no tooltip at rest');
    return badge;
}

function openTooltip(badge) {
    badge.dispatchEvent(new window.Event('focusin', { bubbles: true }));
    assert.equal(document.getElementById('tier-limits-tooltip') !== null, true, 'tooltip opens on focus');
}

function escapeFromDocument() {
    document.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

test('the tier bubble still renders its structured HTML', async () => {
    const badge = await badgeAtRest();
    openTooltip(badge);

    const tip = document.getElementById('tier-limits-tooltip');
    assert.equal(tip.querySelector('.tier-tooltip-header') !== null, true, 'header rendered');
    assert.match(tip.querySelector('.tier-tooltip-name')?.textContent || '', /Plus Tier/);
    const rows = tip.querySelectorAll('.tier-limit-row');
    assert.equal(rows.length, 1, 'one limit row for max_servers');
    assert.match(tip.textContent, /Max servers/);
    assert.match(tip.textContent, /12/);
});

test('a viewport scroll dismisses the tier tooltip and its ARIA link', async () => {
    const badge = await badgeAtRest();
    openTooltip(badge);

    document.dispatchEvent(new window.Event('scroll'));
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true,
        'scroll removes the stale bubble');
    assert.equal((badge.getAttribute('aria-describedby') || '').includes('tier-limits-tooltip'), false,
        'the trigger no longer references the removed bubble');
});

test('document Escape dismisses the tier tooltip and its ARIA link', async () => {
    const badge = await badgeAtRest();
    openTooltip(badge);

    escapeFromDocument();
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true,
        'Escape removes the bubble');
    assert.equal((badge.getAttribute('aria-describedby') || '').includes('tier-limits-tooltip'), false,
        'the trigger no longer references the removed bubble');
});

// Regression: the profile tier-limits tooltip is a position:fixed bubble
// placed once from the badge's viewport rect when it opens. Scrolling moved
// the badge but not the bubble, and a wheel scroll fires no mouseleave, so the
// tooltip stayed pinned over unrelated content at stale coordinates until
// mouseleave/focusout/Escape. The shared tooltip (attachTooltip) was fixed for
// the same pattern in 8b64925c; this pins the equivalent scroll dismissal for
// the separate tier-limits tooltip in members.js.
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

function scrollOn(target) {
    target.dispatchEvent(new window.Event('scroll'));
}

test('a visible tier-limits tooltip is dismissed when the page scrolls', async () => {
    const badge = await badgeAtRest();
    openTooltip(badge);

    scrollOn(document);
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true,
        'scroll removes the stale bubble');
    assert.equal((badge.getAttribute('aria-describedby') || '').includes('tier-limits-tooltip'), false,
        'the trigger no longer references the removed bubble');
});

test('scroll inside a nested scroller dismisses through the capture listener', async () => {
    const badge = await badgeAtRest();
    openTooltip(badge);
    const scroller = document.createElement('div');
    document.body.appendChild(scroller);

    scrollOn(scroller);
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true,
        'nested scroller scroll is caught');
});

test('repeated scroll after dismissal is harmless and no listener leaks', async () => {
    const badge = await badgeAtRest();
    let added = 0;
    let removed = 0;
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.addEventListener = (type, listener, options) => {
        if (type === 'scroll') added += 1;
        return add(type, listener, options);
    };
    window.removeEventListener = (type, listener, options) => {
        if (type === 'scroll') removed += 1;
        return remove(type, listener, options);
    };

    try {
        openTooltip(badge);
        assert.equal(added, 1, 'one capture scroll listener while visible');
        scrollOn(document);
        scrollOn(document);
        assert.equal(document.getElementById('tier-limits-tooltip') === null, true);
        assert.equal(removed, 1, 'the scroll listener is removed on dismissal');
    } finally {
        window.addEventListener = add;
        window.removeEventListener = remove;
    }
});

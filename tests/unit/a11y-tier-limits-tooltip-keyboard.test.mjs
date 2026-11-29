// Tier-limits tooltips used to be hover-only: the badge was a non-focusable
// <span> with only mouseenter/mouseleave, so keyboard users could never open the
// tooltip and no Escape path existed. These assertions are attribute/boolean
// checks plus dispatched events — no happy-dom DOM nodes are deep-diffed.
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

async function badgeWithTooltip() {
    document.body.innerHTML = MODAL;
    await window.showMemberProfile({ user_id: USER, id: USER });
    const badge = document.querySelector('.profile-badge');
    assert.ok(badge, 'badge rendered');
    // openModal() focuses the first focusable control, which is this badge, so
    // the modal's own focus setup opens the tooltip before the test starts.
    // Close it to establish a genuine at-rest state, and keep every assertion
    // scalar so a regression reads as a boolean instead of a DOM deep-diff
    // (which blows the V8 heap on happy-dom element graphs).
    badge.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    return badge;
}

function escapeFromDocument() {
    document.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

test('tier-limits badge is a labelled, focusable tooltip trigger', async () => {
    const badge = await badgeWithTooltip();
    assert.equal(badge.getAttribute('tabindex'), '0', 'badge is in the tab order');
    assert.ok(badge.getAttribute('role'), 'badge exposes a role for assistive tech');
    badge.dispatchEvent(new window.Event('focusin', { bubbles: true }));
    assert.equal(
        (badge.getAttribute('aria-describedby') || '').split(/\s+/).includes('tier-limits-tooltip'),
        true,
        'focused badge references the tooltip it reveals',
    );
});

test('aria-describedby never points at a missing tier-limits tooltip node', async () => {
    const badge = await badgeWithTooltip();
    const refsTooltip = () => (badge.getAttribute('aria-describedby') || '')
        .split(/\s+/).includes('tier-limits-tooltip');

    // At rest no tooltip node exists, so no static reference may dangle.
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true, 'no tooltip at rest');
    assert.equal(refsTooltip(), false, 'no dangling reference at rest');

    // Once the tooltip exists, the link is live.
    badge.dispatchEvent(new window.Event('focusin', { bubbles: true }));
    assert.ok(document.getElementById('tier-limits-tooltip'), 'tooltip node present while linked');
    assert.equal(refsTooltip(), true, 'link present while tooltip exists');

    // Hiding removes the link and the node together.
    badge.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true, 'tooltip removed on hide');
    assert.equal(refsTooltip(), false, 'link removed with the node');
});

test('focusing the badge opens the tooltip and focusout closes it', async () => {
    const badge = await badgeWithTooltip();
    badge.dispatchEvent(new window.Event('focusin', { bubbles: true }));
    assert.ok(document.getElementById('tier-limits-tooltip'), 'focus opens the tooltip');

    badge.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true, 'leaving focus hides the tooltip');
});

test('document Escape dismisses the tier-limits tooltip', async () => {
    const badge = await badgeWithTooltip();
    badge.dispatchEvent(new window.Event('focusin', { bubbles: true }));
    const tip = document.getElementById('tier-limits-tooltip');
    assert.ok(tip);

    escapeFromDocument();
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true,
        'Escape dismisses without moving focus or pointer');
});

test('hover still works and is dismissed by Escape', async () => {
    const badge = await badgeWithTooltip();
    badge.dispatchEvent(new window.Event('mouseenter'));
    assert.ok(document.getElementById('tier-limits-tooltip'));
    escapeFromDocument();
    assert.equal(document.getElementById('tier-limits-tooltip') === null, true);
});

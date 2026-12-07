// Regression: the empty member-roster state was painted into #members-list
// with no role=status / aria-live on the node itself. Screen-reader users got
// no announcement when the roster became empty (or empty again) after a
// server switch. This asserts live-region semantics at the existing paint
// path. Scalar/attribute assertions only; no happy-dom DOM deep-diff.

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
globalThis.getAvatarColor = () => '#5865f2';
globalThis.loadAvatarByUserId = () => {};

globalThis.AppState = {
    currentServer: { id: 'srv1' },
    currentUser: { id: 'me' },
    members: { srv1: [], srv2: [] },
    roles: {},
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

function setup() {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3>Members</h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
    return document.getElementById('members-list');
}

function render(serverId) {
    window.renderMembersList(serverId);
    return document.getElementById('members-list');
}

test('empty roster paints a polite atomic status live region', () => {
    setup();
    AppState.members.srv1 = [];
    AppState.roles.srv1 = [];
    const list = render('srv1');
    const empty = list.querySelector('.empty-state');
    assert.ok(empty, 'empty roster paints an empty-state node');
    assert.equal(
        String(empty.textContent), 'No members in this server yet.',
        'visible copy is unchanged for sighted users',
    );
    assert.equal(empty.getAttribute('role'), 'status', 'empty state is a status');
    assert.equal(empty.getAttribute('aria-live'), 'polite', 'announced politely');
    assert.equal(empty.getAttribute('aria-atomic'), 'true', 'whole message read atomically');
    assert.equal(list.querySelectorAll('.member-item').length, 0, 'no phantom rows');
});

test('live semantics follow the empty state across repaints', () => {
    setup();
    AppState.members.srv1 = [];
    AppState.roles.srv1 = [];
    let list = render('srv1');
    assert.equal(list.querySelector('.empty-state')?.getAttribute('aria-live'), 'polite', 'empty is announced');

    AppState.members.srv1 = [{ user_id: 'u-1', username: 'one', roles: [], presence: { status: 'online' } }];
    list = render('srv1');
    assert.equal(list.querySelector('.empty-state'), null, 'empty state removed when a member arrives');
    assert.equal(list.querySelectorAll('.member-item').length, 1, 'member row renders');

    AppState.members.srv1 = [];
    list = render('srv1');
    const empty = list.querySelector('.empty-state');
    assert.ok(empty, 'empty state repainted when roster empties again');
    assert.equal(empty.getAttribute('role'), 'status', 'repainted node is still a status');
    assert.equal(empty.getAttribute('aria-live'), 'polite', 'repainted node still announces');
    assert.equal(String(empty.textContent).includes('No members'), true, 'no stale cross-server copy');
});

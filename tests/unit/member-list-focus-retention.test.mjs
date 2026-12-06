// UX regression: the member roster is fully re-rendered (BoundedList replaces
// every mounted node) on roster/presence/role updates. A member row holding
// keyboard focus was discarded with the old nodes, so focus fell back to
// <body> on every update and the user lost their place. The render path now
// captures the focused row's key before the rebuild and restores focus to the
// same member afterwards, without stealing focus from outside the list.
//
// happy-dom is used only to mount a tiny three-member roster. Every assertion
// compares scalars (dataset ids, tabIndex, booleans, tagName) rather than DOM
// nodes: a failing node comparison makes the reporter deep-inspect happy-dom
// and can exhaust the heap instead of reporting the failure.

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
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

const activeMemberId = () => document.activeElement?.dataset?.userId ?? null;

function setup() {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3>Members</h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
        <button type="button" id="outside">outside</button>
    `;
    const sidebar = document.getElementById('members-sidebar');
    Object.defineProperty(sidebar, 'clientHeight', { value: 600, configurable: true });
    AppState.members.srv1 = [
        { user_id: 'u-0', username: 'zero', roles: [], presence: { status: 'online' } },
        { user_id: 'u-1', username: 'one', roles: [], presence: { status: 'online' } },
        { user_id: 'u-2', username: 'two', roles: [], presence: { status: 'online' } },
    ];
    AppState.roles.srv1 = [];
    window.renderMembersList('srv1');
    return document.getElementById('members-list');
}

const rowFor = (id) => document.querySelector(`#members-list .member-item[data-user-id="${id}"]`);

test('focus on a member row survives a full roster rebuild', () => {
    const list = setup();
    const before = rowFor('u-1');
    assert.equal(Boolean(before), true, 'row mounted');
    before.focus();
    assert.equal(activeMemberId(), 'u-1', 'row holds focus');

    // A presence-category change for another member forces a full re-render.
    AppState.members.srv1[0].presence = { status: 'offline' };
    window.renderMembersList('srv1');

    const after = rowFor('u-1');
    assert.equal(Boolean(after), true, 'row still mounted');
    assert.equal(Boolean(after && after !== before), true, 'row node was rebuilt');
    assert.equal(before.isConnected, false, 'old node was discarded');
    assert.equal(activeMemberId(), 'u-1', 'focus restored to the same member');
    assert.equal(after.tabIndex, 0, 'restored row is the single Tab stop');
});

test('a focused member who leaves the roster is not replaced by another row', () => {
    setup();
    rowFor('u-2').focus();

    AppState.members.srv1 = AppState.members.srv1.filter((m) => m.user_id !== 'u-2');
    window.renderMembersList('srv1');

    assert.equal(rowFor('u-2'), null, 'departed member is gone');
    assert.equal(document.activeElement?.tagName, 'BODY',
        'focus is not forced onto a different member');
});

test('a render never steals focus from outside the member list', () => {
    setup();
    const outside = document.getElementById('outside');
    outside.focus();
    assert.equal(document.activeElement?.id, 'outside', 'outside control holds focus');

    AppState.members.srv1[0].presence = { status: 'offline' };
    window.renderMembersList('srv1');

    assert.equal(document.activeElement?.id, 'outside', 'focus outside the list is untouched');
});

// Usability regression: a server with no members must not leave the members
// sidebar blank. The empty roster has to render an explanatory message so the
// user can tell "nobody here" from "still loading / broken".
//
// Assertions stay scalar/boolean (text, row counts) on purpose: this suite must
// never deep-diff happy-dom DOM graphs.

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

const EMPTY_TEXT = 'No members';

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

test('an empty member roster shows an empty-state message, not a blank list', () => {
    setup();
    AppState.members.srv1 = [];
    AppState.roles.srv1 = [];
    const list = render('srv1');

    const text = String(list.textContent);
    assert.equal(
        text.includes(EMPTY_TEXT),
        true,
        `empty roster must explain itself, got: ${JSON.stringify(text)}`,
    );
    assert.equal(list.querySelectorAll('.member-item').length, 0, 'no phantom rows');
    assert.equal(
        document.querySelector('#members-sidebar .members-header h3').textContent,
        'Members — 0',
        'header still reports the empty count',
    );
});

test('the empty-state follows the rendered server, with no cross-server leakage', () => {
    setup();

    AppState.members.srv1 = [];
    let list = render('srv1');
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), true, 'srv1 is empty');

    AppState.members.srv2 = [{ user_id: 'u-2', username: 'second server', roles: [], presence: { status: 'online' } }];
    list = render('srv2');
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), false, 'srv2 has a member, no empty state');
    assert.equal(list.querySelectorAll('.member-item').length, 1, 'srv2 row renders');

    AppState.members.srv2 = [];
    list = render('srv2');
    assert.equal(String(list.textContent).includes(EMPTY_TEXT), true, 'srv2 empty again');
    assert.equal(list.querySelectorAll('.member-item').length, 0, 'no stale srv2 row survives');
});

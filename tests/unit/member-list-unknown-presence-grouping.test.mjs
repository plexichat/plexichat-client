// UX regression: renderMembersList() split the roster into online/offline
// buckets by enumerating the known presence tokens. A member whose presence
// carried anything else -- an unknown token, or a presence object without a
// status (a malformed PRESENCE_UPDATE, a legacy value, a partial cached row)
// -- matched neither bucket and silently vanished from the member list, while
// still counting toward the "Members -- N" header. The avatar dot for the very
// same value is already whitelisted to Offline by safeMemberRow(), so the
// grouping disagreed with what the row would have shown: a member is either
// online (online/idle/dnd) or offline (everything else).
//
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.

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

function setup(members) {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3>Members</h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
    AppState.members.srv1 = members;
    AppState.roles.srv1 = [];
    window.renderMembersList('srv1');
    return document.getElementById('members-list');
}

const roster = () => [
    { user_id: 'u-online', username: 'online', roles: [], presence: { status: 'online' } },
    { user_id: 'u-bare', username: 'bare', roles: [], presence: {} },
    { user_id: 'u-unknown', username: 'unknown', roles: [], presence: { status: 'away' } },
    { user_id: 'u-null', username: 'null', roles: [], presence: null },
    { user_id: 'u-invisible', username: 'invisible', roles: [], presence: { status: 'invisible' } },
];

const rowFor = (id) => document.querySelector(`#members-list .member-item[data-user-id="${id}"]`);

test('a presence value outside the online set still renders as an Offline member', () => {
    setup(roster());

    for (const id of ['u-online', 'u-bare', 'u-unknown', 'u-null', 'u-invisible']) {
        assert.equal(Boolean(rowFor(id)), true, `${id} is not dropped from the roster`);
    }
});

test('the grouped header counts agree with the rendered rows and the roster total', () => {
    const list = setup(roster());
    const headers = [...list.querySelectorAll('.members-header h3')].map((h) => h.textContent);

    assert.deepEqual(headers, ['Online — 1', 'Offline — 4'], `headers: ${headers.join(' | ')}`);
    assert.equal(list.querySelectorAll('.member-item').length, 5, 'every roster member has a row');
    assert.match(
        document.querySelector('#members-sidebar .members-header h3').textContent,
        /Members — 5/,
        'the sidebar total matches what is rendered',
    );
});

test('a member with a status-less presence groups with the dot the row actually shows', () => {
    setup(roster());
    const row = rowFor('u-bare');
    const dot = row?.querySelector('.presence-dot');

    assert.equal(dot?.className, 'presence-dot offline', 'the dot is whitelisted to offline');
    assert.equal(dot?.getAttribute('aria-label'), 'Offline', 'and announces the same state');
    const offlineHeader = [...document.querySelectorAll('.members-header h3')]
        .find((h) => h.textContent.startsWith('Offline'));
    assert.equal(Boolean(offlineHeader), true, 'an Offline group exists for that dot');
});

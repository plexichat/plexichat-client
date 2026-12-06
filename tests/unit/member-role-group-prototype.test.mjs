// Regression: renderMembersList keyed its hoisted-role grouping object with
// the raw server-provided role id. A hoisted role whose id collides with an
// Object.prototype key ("__proto__", "constructor", "toString", ...) resolved
// to an inherited, non-array value, so the following `.push()` threw and the
// entire member sidebar failed to render — a remotely triggerable DoS.
// A Map keys by value with no prototype chain.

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

globalThis.AppState = {
    currentServer: { id: 'srv1' },
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/members.js');

test('prototype-colliding hoisted role ids cannot blank the member list', () => {
    document.body.innerHTML = '<div id="members-list"></div>';

    for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
        AppState.roles.srv1 = [
            { id, name: 'Hostile Role', color: '#ff0000', hoist: true, position: 99 },
        ];
        AppState.members.srv1 = [
            { user_id: 'victim', username: 'victim', roles: [id], presence: { status: 'online' } },
        ];

        assert.doesNotThrow(
            () => window.renderMembersList('srv1'),
            `role id ${id} must not throw`,
        );

        const list = document.getElementById('members-list');
        const text = String(list.textContent);
        assert.match(text, /Hostile Role/, `${id}: group header still renders`);
        assert.match(text, /victim/, `${id}: member still renders`);
    }
});

test('normal hoisted role grouping still works', () => {
    document.body.innerHTML = '<div id="members-list"></div>';
    AppState.roles.srv1 = [
        { id: 'role-1', name: 'Moderators', color: '#00ff00', hoist: true, position: 10 },
    ];
    AppState.members.srv1 = [
        { user_id: 'a', username: 'alice', roles: ['role-1'], presence: { status: 'online' } },
        { user_id: 'b', username: 'bob', roles: [], presence: { status: 'online' } },
    ];

    assert.doesNotThrow(() => window.renderMembersList('srv1'));
    const text = String(document.getElementById('members-list').textContent);
    assert.match(text, /Moderators — 1/);
    assert.match(text, /Online — 1/);
});

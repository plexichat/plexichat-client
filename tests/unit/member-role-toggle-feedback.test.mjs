// Usability regression: the member "Manage Roles" modal replaced the clicked
// row's innerHTML with a spinner, then restored the ORIGINAL html string after
// the API call. Restoring innerHTML builds brand-new child nodes, but the
// handler kept using the `checkbox` reference it captured before the spinner.
// Every `checkbox.checked = isAdding` therefore hit a detached node, so the
// visible checkbox stayed in its pre-change state. Consequences: a successful
// assign/remove showed no correct confirmation, and the next click read the
// stale visible state and sent the SAME operation again (add twice / remove
// twice) instead of toggling back.
//
// Scalar/boolean assertions only: no DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
win.escapeHtml = sanitize.escapeHtml;
win.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.getAvatarColor = () => '#5865f2';

globalThis.AppState = {
    currentServer: { id: 's1', owner_id: 'owner' },
    currentUser: { id: 'owner' },
    relationships: [],
    roles: {
        s1: [{ id: 'r1', name: 'Moderator', color: '#ff0000', is_default: false }],
    },
    members: { s1: [] },
};
win.AppState = globalThis.AppState;

win.hasPermission = () => true;
win.renderSpinner = () => '<span class="spinner"></span>';
globalThis.renderMenuLoading = () => '<div class="loading">Loading roles...</div>';

const toasts = [];
win.showToast = (message, type) => { toasts.push({ message: String(message), type }); };
globalThis.showToast = win.showToast;

const apiCalls = [];
globalThis.PlexiAPI = {
    assignRole: async (serverId, memberId, roleId) => {
        apiCalls.push({ op: 'assign', serverId, memberId, roleId });
        return {};
    },
    removeRole: async (serverId, memberId, roleId) => {
        apiCalls.push({ op: 'remove', serverId, memberId, roleId });
        return {};
    },
};
win.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/members.js');

const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

function roleItem() {
    return document.querySelector('#member-roles-list .role-selection-item');
}

test('assigning a role updates the visible checkbox and confirms success', async () => {
    apiCalls.length = 0;
    toasts.length = 0;
    const member = { user_id: 'u1', username: 'alice', roles: [] };

    await win.openMemberRolesModal(member);
    const item = roleItem();
    assert.equal(!!item, true, 'the role row is rendered');
    assert.equal(item.querySelector('input').checked, false, 'starts unchecked');

    item.click();
    await settle();

    assert.equal(apiCalls.length, 1, 'exactly one role API call');
    assert.equal(apiCalls[0].op === 'assign', true, 'assign was called');
    assert.equal(item.querySelector('input').checked, true,
        'the live checkbox reflects the assigned role');
    assert.equal(item.classList.contains('active'), true, 'the row is active');
    assert.equal(toasts.some(t => t.type === 'success'), true,
        'a success confirmation is shown');
});

test('a role change can be toggled back (second click reverses the first)', async () => {
    apiCalls.length = 0;
    toasts.length = 0;
    const member = { user_id: 'u2', username: 'bob', roles: ['r1'] };

    await win.openMemberRolesModal(member);
    const item = roleItem();
    assert.equal(item.querySelector('input').checked, true, 'starts checked');

    item.click(); // remove
    await settle();
    assert.equal(apiCalls.length, 1, 'one call after first click');
    assert.equal(apiCalls[0].op === 'remove', true, 'remove was called');
    assert.equal(item.querySelector('input').checked, false,
        'the live checkbox is unchecked after removal');

    item.click(); // add again
    await settle();
    assert.equal(apiCalls.length, 2, 'two calls after second click');
    assert.equal(apiCalls[1].op === 'assign', true,
        'the second click assigns again instead of repeating remove');
    assert.equal(item.querySelector('input').checked, true,
        'the live checkbox is checked again after re-assign');
});

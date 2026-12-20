// Usability regression: the member "Manage Roles" toggle awaited
// assignRole()/removeRole() and then wrote the result into the shared dialog
// row, the member object and the member sidebar, and toasted success. A
// same-tab account (or server) switch during the request reuses all of those:
// the previous account's continuation painted into the new context and could
// repaint its sidebar for a server it is not looking at. The continuation must
// be dropped when the account or server changed; the row restore is harmless
// and still runs so no spinner is left behind.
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

function reset() {
    AppState.currentUser = { id: 'owner' };
    AppState.currentServer = { id: 's1', owner_id: 'owner' };
    toasts.length = 0;
    apiCalls.length = 0;
    globalThis.PlexiAPI.assignRole = async (serverId, memberId, roleId) => {
        apiCalls.push({ op: 'assign', serverId, memberId, roleId });
        return {};
    };
    globalThis.PlexiAPI.removeRole = async (serverId, memberId, roleId) => {
        apiCalls.push({ op: 'remove', serverId, memberId, roleId });
        return {};
    };
}

test('a role assign that settles after an account switch is dropped', async () => {
    reset();
    let release;
    globalThis.PlexiAPI.assignRole = (serverId, memberId, roleId) => {
        apiCalls.push({ op: 'assign', serverId, memberId, roleId });
        return new Promise((resolve) => { release = resolve; });
    };
    const member = { user_id: 'u1', username: 'alice', roles: [] };

    await win.openMemberRolesModal(member);
    roleItem().click();
    await settle();

    AppState.currentUser = { id: 'other-account' };
    release({});
    await settle();

    assert.equal(member.roles.length, 0,
        'the previous account continuation must not mutate the member roles');
    assert.equal(toasts.some(t => t.type === 'success'), false,
        'no success toast in the new account');
});

test('a role assign that settles after a server switch is dropped', async () => {
    reset();
    let release;
    globalThis.PlexiAPI.assignRole = (serverId, memberId, roleId) => {
        apiCalls.push({ op: 'assign', serverId, memberId, roleId });
        return new Promise((resolve) => { release = resolve; });
    };
    const member = { user_id: 'u2', username: 'bob', roles: [] };

    await win.openMemberRolesModal(member);
    roleItem().click();
    await settle();

    AppState.currentServer = { id: 's2', owner_id: 'owner' };
    release({});
    await settle();

    assert.equal(member.roles.length, 0,
        'the previous server continuation must not mutate the member roles');
    assert.equal(toasts.some(t => t.type === 'success'), false,
        'no success toast for the abandoned server');
});

test('an unchanged account and server still applies the role toggle', async () => {
    reset();
    const member = { user_id: 'u3', username: 'carol', roles: [] };

    await win.openMemberRolesModal(member);
    roleItem().click();
    await settle();

    assert.equal(member.roles.length, 1, 'the member state is updated');
    assert.equal(member.roles[0], 'r1', 'the assigned role id is recorded');
    assert.equal(toasts.some(t => t.type === 'success'), true,
        'the success confirmation still shows');
});

// Usability regression: the Create/Edit Role save and the role delete
// continuations were not fenced by account. A same-tab account switch reuses
// this module and the shared #role-modal, so a save that settled afterwards
// still showed its toast, cleared the draft guard, closed the dialog and
// reloaded the roles list for the new account; a resolved {error} or a
// rejected request was announced in the new account's dialog. The delete
// continuation could also send the request under the new account's
// credentials after a switch while the confirm dialog was open. The
// continuation must be dropped when the signed-in account changed.
//
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: 'srv-a' },
    roles: {},
    servers: [],
    permissions: {},
};

const toasts = [];
window.showToast = (message, type) => { toasts.push({ message: String(message), type }); };
globalThis.showToast = window.showToast;

const api = {
    createRole: async () => ({}),
    updateRole: async () => ({}),
    deleteRole: async () => ({}),
    getRoles: async () => [],
};
const roleLoads = [];
api.getRoles = (serverId) => { roleLoads.push(String(serverId)); return Promise.resolve([]); };
const deleteCalls = [];
globalThis.PlexiAPI = window.PlexiAPI = api;

const {
    openCreateRoleModal,
    openEditRoleModal,
    deleteRole,
} = await import('../../src/js/modules/servers/parts/server-roles.js');

const settle = async () => {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
};

function reset() {
    document.getElementById('role-modal')?.remove();
    document.body.innerHTML = '<div id="roles-list"></div>';
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: 'srv-a' };
    AppState.roles = {};
    toasts.length = 0;
    roleLoads.length = 0;
    deleteCalls.length = 0;
    api.createRole = async () => ({});
    api.updateRole = async () => ({});
    api.deleteRole = async (...args) => { deleteCalls.push(args); return {}; };
}

function modal() {
    return document.getElementById('role-modal');
}

function submitButton() {
    return document.querySelector('#role-form button[type="submit"]');
}

function submit() {
    document.getElementById('role-form').dispatchEvent(
        new window.Event('submit', { bubbles: true, cancelable: true }),
    );
}

function gate(method) {
    let resolve;
    let reject;
    const pending = new Promise((res, rej) => { resolve = res; reject = rej; });
    api[method] = () => pending;
    return { resolve: (value) => resolve(value), reject: (err) => reject(err) };
}

test('a role update that settles after an account switch is dropped', async () => {
    reset();
    openEditRoleModal('srv-a', { id: 'role-1', name: 'Moderator', permissions: {} });
    const save = gate('updateRole');

    submit();
    await settle();
    assert.equal(submitButton().disabled, true, 'the save is in flight');

    AppState.currentUser = { id: 'user-b' };
    save.resolve({});
    await settle();

    assert.deepEqual(toasts, [], 'the previous account save shows no toast');
    assert.equal(modal().classList.contains('hidden'), false,
        'the new account dialog is not closed');
    assert.deepEqual(roleLoads, [], 'no roles reload for the previous account server');
    assert.equal(submitButton().disabled, false, 'the busy state is still released');
});

test('a role create that settles after an account switch is dropped', async () => {
    reset();
    openCreateRoleModal('srv-a');
    const save = gate('createRole');

    submit();
    await settle();
    AppState.currentUser = { id: 'user-b' };
    save.resolve({});
    await settle();

    assert.deepEqual(toasts, [], 'no success toast in the new account');
    assert.equal(modal().classList.contains('hidden'), false, 'dialog stays open');
    assert.deepEqual(roleLoads, [], 'no roles reload');
});

test('a resolved error from the previous account is not announced', async () => {
    reset();
    openEditRoleModal('srv-a', { id: 'role-1', name: 'Moderator', permissions: {} });
    const save = gate('updateRole');

    submit();
    await settle();
    AppState.currentUser = { id: 'user-b' };
    save.resolve({ error: { message: 'Invalid scope' } });
    await settle();

    assert.equal(document.getElementById('role-error').textContent, '',
        'the new account does not inherit the previous error copy');
    assert.equal(document.getElementById('role-name').getAttribute('aria-invalid'), null,
        'the new account field is not flagged invalid');
    assert.deepEqual(toasts, [], 'no error toast either');
});

test('a rejected request from the previous account is not announced', async () => {
    reset();
    openEditRoleModal('srv-a', { id: 'role-1', name: 'Moderator', permissions: {} });
    const save = gate('updateRole');

    submit();
    await settle();
    AppState.currentUser = { id: 'user-b' };
    save.reject(new Error('network down'));
    await settle();

    assert.equal(document.getElementById('role-error').textContent, '',
        'a previous-account failure is not the new account error');
});

test('a save for the same account still applies', async () => {
    reset();
    openEditRoleModal('srv-a', { id: 'role-1', name: 'Moderator', permissions: {} });

    submit();
    await settle();

    assert.equal(toasts.length, 1, 'one success toast');
    assert.equal(toasts[0].type, 'success', 'success feedback');
    assert.equal(modal().classList.contains('hidden'), true, 'the dialog closes');
    assert.deepEqual(roleLoads, ['srv-a'], 'the roles list reloads for the saved server');
});

test('a delete confirmed after an account switch is not sent', async () => {
    reset();
    const pending = deleteRole('srv-a', 'role-1', 'Moderator');
    await settle();

    AppState.currentUser = { id: 'user-b' };
    document.querySelector('.pcx-confirm-accept').click();
    await pending;
    await settle();

    assert.equal(deleteCalls.length, 0,
        'the new account must not send the previous account delete');
});

test('a delete response that lands after an account switch is dropped', async () => {
    reset();
    let release;
    api.deleteRole = (...args) => {
        deleteCalls.push(args);
        return new Promise((resolve) => { release = resolve; });
    };

    const pending = deleteRole('srv-a', 'role-1', 'Moderator');
    await settle();
    document.querySelector('.pcx-confirm-accept').click();
    await settle();
    assert.equal(deleteCalls.length, 1, 'the delete was sent for the confirmed account');

    AppState.currentUser = { id: 'user-b' };
    release({});
    await pending;
    await settle();

    assert.deepEqual(toasts, [], 'no delete toast in the new account');
    assert.deepEqual(roleLoads, [], 'no roles reload for the previous account server');
});

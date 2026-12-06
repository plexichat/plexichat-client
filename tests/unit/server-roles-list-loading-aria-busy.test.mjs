/**
 * UX-ZA250 regression: the server-settings #roles-list painted a spinner via
 * showElementLoading() while getRoles() was in flight but never exposed
 * aria-busy, so assistive tech had no programmatic busy state for the fetch.
 * Scalar/attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const rolesList = win.document.createElement('div');
rolesList.id = 'roles-list';
win.document.body.appendChild(rolesList);

function reset() {
    rolesList.innerHTML = '';
    rolesList.removeAttribute('data-loading');
    rolesList.removeAttribute('aria-busy');
    globalThis.AppState = {
        currentUser: { id: 'me' },
        currentServer: { id: 'srv1' },
        roles: {},
    };
    win.AppState = globalThis.AppState;
}

function setApi(request) {
    globalThis.PlexiAPI = { getRoles: request };
    win.PlexiAPI = globalThis.PlexiAPI;
}

const { loadServerRoles } = await import(
    '../../src/js/modules/servers/parts/server-roles.js'
);
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('roles list advertises aria-busy while the request is in flight', async () => {
    reset();
    let resolveRequest;
    setApi(() => new Promise((resolve) => { resolveRequest = resolve; }));

    const pending = loadServerRoles('srv1');
    await flush();
    assert.equal(rolesList.getAttribute('aria-busy'), 'true', 'list is busy while loading');
    assert.equal(rolesList.querySelectorAll('.pcx-loading-overlay').length, 1, 'spinner is visible');

    resolveRequest([{ id: 'r1', name: 'Admin', permissions: {} }]);
    await pending;
    assert.equal(rolesList.getAttribute('aria-busy'), 'false', 'busy cleared after success');
});

test('roles list clears aria-busy on a failed request', async () => {
    reset();
    setApi(async () => ({ error: { message: 'offline' } }));

    await loadServerRoles('srv1');

    assert.equal(rolesList.getAttribute('aria-busy'), 'false', 'busy cleared after failure');
    assert.equal(rolesList.querySelector('[role="alert"]') !== null, true, 'error panel rendered');
});

test('roles list clears aria-busy when the request throws', async () => {
    reset();
    setApi(async () => { throw new Error('network'); });

    await assert.rejects(loadServerRoles('srv1'), /network/);
    assert.equal(rolesList.getAttribute('aria-busy'), 'false', 'busy cleared on a thrown request');
});

test('a stale response does not clear the busy flag of the newest load', async () => {
    reset();
    const resolvers = [];
    setApi(() => new Promise((resolve) => { resolvers.push(resolve); }));

    const first = loadServerRoles('srv1');
    await flush();
    assert.equal(rolesList.getAttribute('aria-busy'), 'true');
    const second = loadServerRoles('srv1');
    await flush();
    assert.equal(rolesList.getAttribute('aria-busy'), 'true');

    resolvers[0]([{ id: 'stale', name: 'Stale', permissions: {} }]);
    await first;
    assert.equal(rolesList.getAttribute('aria-busy'), 'true', 'stale load must not release the flag');

    resolvers[1]([{ id: 'fresh', name: 'Fresh', permissions: {} }]);
    await second;
    assert.equal(rolesList.getAttribute('aria-busy'), 'false', 'newest load releases the flag');
});

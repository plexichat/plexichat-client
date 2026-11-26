/**
 * UX-1r3 regression: opening the server-settings Roles tab issues an async
 * getRoles() request. On failure, loadServerRoles() used to replace the list
 * with a plain `<div class="error">Failed to load roles</div>` — visible text
 * only, with no role=alert, no focus move and no Retry action reachable, so
 * assistive tech never learned the load had failed and the user had no
 * in-place recovery. The failure now renders as an announced alert with a
 * native, keyboard-reachable Retry button. Scalar/attribute assertions only;
 * no happy-dom DOM deep-diff.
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

test('a failed roles load renders an announced, keyboard-recoverable alert', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; return { error: { message: 'offline' } }; });

    await loadServerRoles('srv1');

    assert.equal(calls, 1, 'the loader actually attempted the request');
    const alertEl = rolesList.querySelector('[role="alert"]');
    assert.ok(alertEl, 'the failure is exposed as an alert region');
    assert.equal(
        String(alertEl.textContent).includes('Failed to load roles'), true,
        `expected a failure message, got ${JSON.stringify(String(alertEl.textContent))}`,
    );
    const retry = alertEl.querySelector('button');
    assert.ok(retry, 'a retry action is present');
    assert.equal(retry.tagName, 'BUTTON', 'retry is a native, keyboard-reachable button');
    assert.equal(retry.type, 'button');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading roles');
    assert.equal(String(retry.textContent).includes('Retry'), true);

    retry.click();
    await flush();
    await flush();
    assert.equal(calls, 2, 'retry re-issues the request');
});

test('a later successful load replaces the alert with the roles list', async () => {
    reset();
    let fail = true;
    setApi(async () => {
        if (fail) return { error: { message: 'offline' } };
        return [{ id: 'r1', name: 'Admin', permissions: {} }];
    });

    await loadServerRoles('srv1');
    assert.ok(rolesList.querySelector('[role="alert"]'), 'precondition: alert shown');

    fail = false;
    await loadServerRoles('srv1');

    assert.equal(rolesList.querySelector('[role="alert"]'), null, 'no stale alert after success');
    assert.equal(rolesList.querySelector('.roles-list-retry'), null, 'no retry after a successful load');
    assert.equal(rolesList.querySelectorAll('.role-item').length >= 1, true, 'real rows are rendered');
});

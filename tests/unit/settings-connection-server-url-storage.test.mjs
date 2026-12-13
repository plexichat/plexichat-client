/**
 * Saved-server regression: the Connection settings form persisted the server
 * address under the legacy hyphen key `plexichat-server-address`, while the
 * rest of the app (API bootstrap, login, register) resolves the server from
 * `plexichat_server_url`. "Save & Reconnect" therefore reloaded into the old
 * server, and clearing the field left the canonical key behind.
 * Scalar assertions only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// api/index.js may probe the server while it initializes; keep the test off
// the network. The form handler is exercised with an already-absolute URL so
// it never reaches the HTTPS probe.
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({}),
});

const {
    loadServerConfig,
    setupServerConfigForm,
} = await import('../../src/js/settings/connection/index.js');

const CANONICAL = 'plexichat_server_url';
const LEGACY = 'plexichat-server-address';

function setupDom({ input = '' } = {}) {
    document.body.innerHTML = `
        <form id="server-config-form">
            <input id="server-address" value="${input}">
            <button type="submit">Save &amp; Reconnect</button>
        </form>
        <div id="connection-indicator"></div>
        <span id="connection-status-text"></span>
    `;
    return document.getElementById('server-address');
}

function submitForm() {
    const form = document.getElementById('server-config-form');
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

test('loadServerConfig restores the canonical saved server URL', () => {
    localStorage.clear();
    localStorage.setItem(CANONICAL, 'https://canonical.example.com');
    const input = setupDom();
    loadServerConfig();
    assert.equal(input.value, 'https://canonical.example.com');
});

test('loadServerConfig still restores the legacy hyphen key', () => {
    localStorage.clear();
    localStorage.setItem(LEGACY, 'https://legacy.example.com');
    const input = setupDom();
    loadServerConfig();
    assert.equal(input.value, 'https://legacy.example.com');
});

test('saving the server address writes the canonical key and drops the legacy one', () => {
    localStorage.clear();
    localStorage.setItem(LEGACY, 'https://old.example.com');
    setupDom({ input: 'https://new.example.com' });
    setupServerConfigForm();

    const toasts = [];
    window.showToast = (message, type) => toasts.push({ message, type });
    const timers = [];
    const originalSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms) => {
        timers.push({ fn, ms });
        return 0;
    };
    try {
        submitForm();
    } finally {
        globalThis.setTimeout = originalSetTimeout;
    }

    assert.equal(localStorage.getItem(CANONICAL), 'https://new.example.com');
    assert.equal(localStorage.getItem(LEGACY), null);
    assert.equal(toasts.at(-1).message, 'Server address saved. Reconnecting...');
    assert.equal(timers.length, 1, 'a reconnect reload is scheduled');
    assert.equal(timers[0].ms, 1000);
});

test('clearing the server address removes both saved keys', () => {
    localStorage.clear();
    localStorage.setItem(CANONICAL, 'https://canonical.example.com');
    localStorage.setItem(LEGACY, 'https://legacy.example.com');
    setupDom({ input: '' });
    setupServerConfigForm();

    window.showToast = () => {};
    submitForm();

    assert.equal(localStorage.getItem(CANONICAL), null);
    assert.equal(localStorage.getItem(LEGACY), null);
});

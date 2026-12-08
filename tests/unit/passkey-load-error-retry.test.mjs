// UX regression: a failed passkey load painted error copy with no recovery
// action. The only way to retry a transient failure was to leave Settings and
// come back. Both loaders (the security panel and the sessions mirror) now
// render the failure with a Retry control that re-runs the same request in
// place; a retried failure keeps exactly one live Retry, and a retried success
// replaces the error state with real rows.
//
// Scalar / attribute assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The api/settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// passkeys.js touches `document`/`window` at import time, so the happy-dom
// globals must exist first.
const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// loadPasskeys renders only when WebAuthn is "supported".
window.PublicKeyCredential = function () {};
window.showToast = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
const { loadPasskeys } = await import('../../src/js/settings/security/passkeys.js');
const sessions = await import('../../src/js/modules/settings/settings-sessions.js');

const ROW = {
    id: '7',
    device_name: 'Laptop',
    device_type: 'platform',
    created_at: 1704067200000,
};
const REFUSAL = { error: { message: 'Session expired', code: 401 } };

function mountList() {
    document.body.innerHTML =
        '<div id="passkey-list"></div><button id="add-passkey-btn"></button>';
    return document.getElementById('passkey-list');
}

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

test('a failed load offers a Retry that re-runs the request', async () => {
    const list = mountList();
    let calls = 0;
    PlexiAPI.listPasskeys = async () => {
        calls += 1;
        return calls === 1 ? REFUSAL : [ROW];
    };

    await loadPasskeys();

    assert.match(list.textContent, /Failed to load passkeys/);
    const retry = list.querySelector('.passkey-list-retry');
    assert.ok(retry, 'the failure is no longer a dead end');
    assert.equal(retry.tagName, 'BUTTON', 'retry is a real button');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading passkeys', 'retry has an accessible name');
    assert.equal(list.querySelectorAll('.passkey-item').length, 0, 'a failure renders no fake rows');

    retry.click();
    await flush();

    assert.equal(calls, 2, 'Retry issued exactly one fresh request');
    assert.equal(list.querySelectorAll('.passkey-item').length, 1, 'the retried load renders the row');
    assert.equal(list.querySelector('.passkey-list-retry'), null, 'the error state is gone after success');
    assert.doesNotMatch(list.textContent, /Failed to load passkeys/);
});

test('a retry that fails again leaves exactly one live Retry', async () => {
    const list = mountList();
    let calls = 0;
    PlexiAPI.listPasskeys = async () => {
        calls += 1;
        return { error: { message: 'still offline' } };
    };

    await loadPasskeys();
    list.querySelector('.passkey-list-retry').click();
    await flush();

    assert.equal(calls, 2, 'the retry ran');
    assert.equal(list.querySelectorAll('.passkey-list-retry').length, 1, 'retries do not stack');
    assert.match(list.textContent, /Failed to load passkeys/, 'the failure is still reported');
});

test('the sessions mirror retries too', async () => {
    const list = mountList();
    let calls = 0;
    PlexiAPI.listPasskeys = async () => {
        calls += 1;
        return calls === 1 ? REFUSAL : [ROW];
    };

    await sessions.loadPasskeys();
    const retry = list.querySelector('.passkey-list-retry');
    assert.ok(retry, 'the mirror renders the retry affordance');

    retry.click();
    await flush();

    assert.equal(calls, 2, 'mirror retry issued one fresh request');
    assert.equal(list.querySelectorAll('.passkey-item').length, 1, 'the mirror renders the retried row');
    assert.equal(list.querySelector('.passkey-list-retry'), null, 'mirror error state is gone');
});

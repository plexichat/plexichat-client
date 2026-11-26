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
// The security panel imports the api module, the sessions panel calls the bare
// global; point both at the same stub.
globalThis.PlexiAPI = PlexiAPI;
const { loadPasskeys } = await import('../../src/js/settings/security/passkeys.js');
// Read through the namespace: destructuring a dynamic import copies the value
// once, and this binding is a live `let`.
const state = await import('../../src/js/settings/state.js');
const sessions = await import('../../src/js/modules/settings/settings-sessions.js');

// PlexiAPI resolves with {error} rather than throwing, and that object is
// truthy. `passkeys || []` therefore kept it, published it as the passkey list
// the rename/revoke flows search, and then threw from `.map` -- after which the
// panel could also have read as "No passkeys registered yet.", which is the one
// thing a refused security list must never claim.

const REFUSAL = { error: { message: 'Session expired', code: 401 } };

function mountList() {
    document.body.innerHTML =
        '<div id="passkey-list"></div><button id="add-passkey-btn"></button>';
    return document.getElementById('passkey-list');
}

test('a refused load reports the failure instead of claiming no passkeys', async () => {
    const list = mountList();
    PlexiAPI.listPasskeys = async () => REFUSAL;

    await loadPasskeys();

    assert.match(list.textContent, /Failed to load passkeys/);
    assert.doesNotMatch(
        list.textContent,
        /No passkeys registered yet/,
        'a refusal is not an empty list',
    );
    assert.equal(list.querySelector('.passkey-item'), null, 'nothing is rendered');
});

test('a refused load leaves the shared passkey list an array', async () => {
    mountList();
    PlexiAPI.listPasskeys = async () => REFUSAL;

    await loadPasskeys();

    assert.ok(
        Array.isArray(state.currentPasskeys),
        'the rename/revoke flows call .find on this list',
    );
    assert.equal(state.currentPasskeys.length, 0);
});

test('a loaded list is still published and rendered', async () => {
    const list = mountList();
    PlexiAPI.listPasskeys = async () => [
        { id: '7', device_name: 'Laptop', device_type: 'platform', created_at: 1704067200000 },
    ];

    await loadPasskeys();

    assert.equal(state.currentPasskeys.length, 1, 'the list is published');
    assert.equal(list.querySelectorAll('.passkey-item').length, 1, 'the row renders');
});

test('the sessions settings panel reports a refused load the same way', async () => {
    const list = mountList();
    PlexiAPI.listPasskeys = async () => REFUSAL;

    await sessions.loadPasskeys();

    assert.match(list.textContent, /Failed to load passkeys/);
    assert.doesNotMatch(
        list.textContent,
        /No passkeys registered yet/,
        'a refusal is not an empty list',
    );
});

// renamePasskey searches the list that loadPasskeys publishes, so a refusal
// that left the error object there rejected with "currentPasskeys.find is not a
// function" on the next rename instead of reporting the passkey it never saw.
test('a refused load leaves the sessions passkey list searchable', async () => {
    mountList();
    PlexiAPI.listPasskeys = async () => REFUSAL;

    await sessions.loadPasskeys();

    await assert.doesNotReject(
        () => sessions.renamePasskey('7'),
        'the passkey list stays searchable after a refused load',
    );
});

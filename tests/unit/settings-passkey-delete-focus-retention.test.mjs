// Regression: removing a passkey settles by rebuilding #passkey-list via
// loadPasskeys() (innerHTML swap), which detaches the clicked Remove button.
// Unlike the application delete (refocusApplicationDelete in
// settings/applications/index.js) and the session/device revokes, which
// already refocus by slot, revokePasskey recorded neither focus nor slot, so
// a keyboard user activating Remove was dumped on <body> even when further
// passkey rows remained. Focus must move to the Remove button of the row
// that slides into the removed slot (scanning forward, then backward),
// falling back to the list container only when no row remains, and must not
// be stolen when the button never held focus.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The api/settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.confirm = () => true;
win.confirm = globalThis.confirm;

// loadPasskeys renders only when WebAuthn is "supported".
win.PublicKeyCredential = function () {};
win.showToast = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const INITIAL = () => [
    { id: 'pk-1', device_name: 'Laptop', device_type: 'platform', created_at: 1704067200000 },
    { id: 'pk-2', device_name: 'Phone', device_type: 'cross_platform', created_at: 1704067200000 },
];

let passkeys = INITIAL();
PlexiAPI.listPasskeys = () => Promise.resolve(passkeys.map((pk) => ({ ...pk })));
PlexiAPI.revokePasskey = (passkeyId) => {
    passkeys = passkeys.filter((pk) => String(pk.id) !== String(passkeyId));
    return Promise.resolve({});
};

const { loadPasskeys } = await import('../../src/js/settings/security/passkeys.js');

const settle = () => new Promise((r) => setImmediate(r));

async function setup(items = INITIAL()) {
    document.body.innerHTML =
        '<button type="button" id="outside-btn">Outside</button>' +
        '<div id="passkey-list"></div>' +
        '<button type="button" id="add-passkey-btn">Add passkey</button>';
    passkeys = items;
    await loadPasskeys();
    return document.querySelectorAll('#passkey-list .revoke-passkey-btn');
}

test('removing the focused passkey moves focus to the next row remove button', async () => {
    const buttons = await setup();
    assert.equal(buttons.length, 2, 'two remove buttons render');

    buttons[0].focus();
    assert.equal(document.activeElement === buttons[0], true, 'first remove button focused before removal');

    buttons[0].click();
    await settle();
    await settle();
    await settle();

    const remaining = document.querySelectorAll('#passkey-list .revoke-passkey-btn');
    assert.equal(remaining.length, 1, 'one passkey remains after removal');
    assert.equal(document.querySelectorAll('#passkey-list .passkey-item').length, 1,
        'one passkey row remains');
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved to the remaining remove button instead of <body>');
});

test('removing the last focused passkey moves focus back to the previous row', async () => {
    const buttons = await setup();
    assert.equal(buttons.length, 2, 'two remove buttons render');

    buttons[1].focus();
    assert.equal(document.activeElement === buttons[1], true, 'second remove button focused before removal');

    buttons[1].click();
    await settle();
    await settle();
    await settle();

    const remaining = document.querySelectorAll('#passkey-list .revoke-passkey-btn');
    assert.equal(remaining.length, 1, 'one passkey remains after removal');
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved back to the remaining remove button instead of <body>');
});

test('removing the only focused passkey falls back to the list container', async () => {
    const buttons = await setup(INITIAL().slice(0, 1));
    assert.equal(buttons.length, 1, 'one remove button renders');

    buttons[0].focus();
    assert.equal(document.activeElement === buttons[0], true, 'only remove button focused before removal');

    buttons[0].click();
    await settle();
    await settle();
    await settle();

    const list = document.getElementById('passkey-list');
    assert.equal(document.querySelectorAll('#passkey-list .passkey-item').length, 0,
        'no passkey rows remain');
    assert.equal(document.activeElement === list, true,
        'focus fell back to the list container instead of <body>');
    assert.equal(list.getAttribute('tabindex'), '-1', 'list is a focus stop');
});

test('removing an unfocused passkey does not steal focus', async () => {
    const buttons = await setup();
    const outside = document.getElementById('outside-btn');
    outside.focus();
    assert.equal(document.activeElement === outside, true, 'outside button focused before removal');

    buttons[0].click();
    await settle();
    await settle();
    await settle();

    assert.equal(document.querySelectorAll('#passkey-list .revoke-passkey-btn').length, 1,
        'one passkey remains after removal');
    assert.equal(document.activeElement === outside, true,
        'focus stayed on the unrelated control; removal did not steal it');
});

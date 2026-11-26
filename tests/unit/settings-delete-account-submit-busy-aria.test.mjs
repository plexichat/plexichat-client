/**
 * Regression: the delete-account submit button was disabled visually (spinner
 * plus "Scheduling Deletion..." label) while the async PlexiAPI.deleteAccount
 * request was in flight, but it never exposed aria-busy/aria-disabled or any
 * progress state to assistive technology. Screen-reader users were left with no
 * indication that the long deletion request was still running.
 *
 * Assertions stay scalar/attribute only: no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.showToast = () => {};
win.renderSpinner = (size) => `<span class="spinner ${size}"></span>`;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { setupDeleteAccount } = await import('../../src/js/settings/account/delete.js');

function mount() {
    // Re-bind globals at point of use so this file is independent of test order.
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    document.body.innerHTML = `
        <button id="delete-account-btn">Delete account</button>
        <div id="delete-account-modal" class="hidden">
            <form id="delete-account-form">
                <input id="delete-password" />
                <input id="delete-2fa-code" />
                <div id="delete-account-error"></div>
                <button type="submit">Confirm Deletion</button>
            </form>
        </div>
    `;
    document.getElementById('delete-password').value = 'pw';
    document.getElementById('delete-2fa-code').value = '';
    setupDeleteAccount();
    const form = document.getElementById('delete-account-form');
    return { form, button: form.querySelector('button[type="submit"]') };
}

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

async function exercise(settle) {
    const { form, button } = mount();
    let calls = 0;
    let resolveGate;
    let rejectGate;
    const gate = new Promise((resolve, reject) => { resolveGate = resolve; rejectGate = reject; });
    const original = PlexiAPI.deleteAccount;
    PlexiAPI.deleteAccount = () => { calls++; return gate; };

    try {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));

        assert.equal(calls, 1, 'one deletion request started');
        assert.equal(button.disabled, true, 'submit button visually disabled in flight');
        assert.equal(button.getAttribute('aria-busy'), 'true',
            'submit button reports busy to assistive tech in flight');
        assert.match(button.textContent, /Scheduling Deletion/, 'visible busy label present');

        settle(resolveGate, rejectGate);
        await tick();

        assert.equal(button.disabled, false, 'button re-enabled after the request settles');
        assert.equal(button.getAttribute('aria-busy'), null, 'busy state cleared after settle');
        assert.match(button.textContent, /Confirm Deletion/, 'original label restored');
    } finally {
        PlexiAPI.deleteAccount = original;
    }
}

test('delete submit exposes aria-busy while the deletion request is in flight', async () => {
    await exercise((resolve) => resolve({ error: { message: 'Invalid password', code: 401 } }));
});

test('delete submit clears aria-busy when the request throws', async () => {
    await exercise((_resolve, reject) => reject(new Error('offline')));
});

test('delete handler sets aria-busy on start and clears it on both failure paths', () => {
    const src = readFileSync(
        new URL('../../src/js/settings/account/delete.js', import.meta.url), 'utf8'
    );
    const at = src.indexOf("form.addEventListener('submit'");
    assert.notEqual(at, -1, 'submit handler exists');
    const handler = src.slice(at);
    assert.match(handler, /submitBtn\.setAttribute\('aria-busy', 'true'\)/,
        'busy state announced when the request starts');
    assert.equal(
        (handler.match(/submitBtn\.removeAttribute\('aria-busy'\)/g) || []).length,
        2,
        'busy state cleared on both the API-error and network-error paths'
    );
});

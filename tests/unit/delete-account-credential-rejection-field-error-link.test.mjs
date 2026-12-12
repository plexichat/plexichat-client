/**
 * A11y regression (WCAG 3.3.1), the remaining sibling of the enable- and
 * disable-2FA gate fixes: the delete-account gate has two credential fields
 * (#delete-password, #delete-2fa-code) but flagged #delete-password for
 * every server error. A 401 naming only the 2FA code ("Invalid 2FA code",
 * the disable route's distinguishable wording) therefore flagged and
 * focused the password instead of the code, and a 429/500 flagged a field
 * whose credential may be correct. The current server collapses both
 * credential failures into one generic 400 "Invalid password or 2FA code";
 * that generic rejection now flags both fields like disable-2FA's generic
 * 401, with focus on the first. Non-credential failures stay banner-only
 * on the assertive #delete-account-error region.
 *
 * Scalar / attribute assertions only: no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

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
                <div id="delete-2fa-group">
                    <input id="delete-2fa-code" />
                </div>
                <div id="delete-account-error" role="alert" aria-live="assertive"></div>
                <button type="submit">Confirm Deletion</button>
            </form>
        </div>
    `;
    document.getElementById('delete-password').value = 'pw';
    document.getElementById('delete-2fa-code').value = '000000';
    setupDeleteAccount();
    return document.getElementById('delete-account-form');
}

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

async function submit(result) {
    const form = mount();
    const original = PlexiAPI.deleteAccount;
    PlexiAPI.deleteAccount = async () => result;
    try {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
        await tick();
        await tick();
    } finally {
        PlexiAPI.deleteAccount = original;
    }
    return form;
}

function fieldState(id) {
    const field = document.getElementById(id);
    const describedBy = field.getAttribute('aria-describedby') || '';
    return {
        invalid: field.getAttribute('aria-invalid') === 'true',
        associated: describedBy.split(/\s+/).filter(Boolean).includes('delete-account-error'),
        focused: document.activeElement === field,
    };
}

function errorText() {
    return (document.getElementById('delete-account-error').textContent || '').trim();
}

test('a code-only 401 flags, links and focuses the 2FA code field, not the password', async () => {
    await submit({ error: { message: 'Invalid 2FA code', code: 401 } });

    const code = fieldState('delete-2fa-code');
    const password = fieldState('delete-password');
    assert.equal(errorText(), 'Invalid 2FA code', 'the named rejection stays visible');
    assert.equal(code.invalid, true, 'the code field is flagged');
    assert.equal(code.associated, true, 'the code field is linked to the error');
    assert.equal(code.focused, true, 'focus moves to the code field to correct');
    assert.equal(password.invalid, false, 'a correct password is not marked invalid');
    assert.equal(password.focused, false, 'focus does not land on the password field');
});

test('a password-only 401 flags only the password field', async () => {
    await submit({ error: { message: 'Incorrect password', code: 401 } });

    const password = fieldState('delete-password');
    const code = fieldState('delete-2fa-code');
    assert.equal(errorText(), 'Invalid password', 'the rejection is normalized to the password copy');
    assert.equal(password.invalid, true, 'the password field is flagged');
    assert.equal(password.associated, true, 'the password field is linked to the error');
    assert.equal(password.focused, true, 'focus moves to the password field');
    assert.equal(code.invalid, false, 'the code field is not flagged for a password rejection');
});

test('a generic 401 flags both credential fields and focuses the first', async () => {
    await submit({ error: { message: 'Invalid password or 2FA code', code: 401 } });

    const password = fieldState('delete-password');
    const code = fieldState('delete-2fa-code');
    assert.equal(errorText(), 'Invalid password or 2FA code', 'the generic rejection stays visible');
    assert.equal(password.invalid, true, 'the password field is flagged');
    assert.equal(code.invalid, true, 'the code field is flagged');
    assert.equal(password.associated, true, 'the password field is linked to the error');
    assert.equal(code.associated, true, 'the code field is linked to the error');
    assert.equal(password.focused, true, 'focus lands on the first credential field');
});

test('the current backend generic 400 credential rejection flags both fields', async () => {
    await submit({ error: { message: 'Invalid password or 2FA code', code: 400 } });

    assert.equal(errorText(), 'Invalid password or 2FA code', 'the generic rejection stays visible');
    assert.equal(fieldState('delete-password').invalid, true, 'the password field is flagged');
    assert.equal(fieldState('delete-2fa-code').invalid, true, 'the code field is flagged');
    assert.equal(fieldState('delete-password').focused, true, 'focus lands on the first field');
});

test('a 500 stays banner-only and flags neither credential field', async () => {
    await submit({ error: { message: 'Internal server error', code: 500 } });

    assert.equal(errorText(), 'Internal server error', 'the failure stays visible in the alert region');
    assert.equal(fieldState('delete-password').invalid, false, 'a server fault does not blame the password');
    assert.equal(fieldState('delete-2fa-code').invalid, false, 'a server fault does not blame the code');
    const submitBtn = document.querySelector('#delete-account-form button[type="submit"]');
    assert.equal(submitBtn.disabled, false, 'the form is handed back for a retry');
});

test('a 429 stays banner-only and flags neither credential field', async () => {
    await submit({ error: { message: 'Too many attempts; try again later', code: 429 } });

    assert.equal(errorText(), 'Too many attempts; try again later', 'the throttling message stays visible');
    assert.equal(fieldState('delete-password').invalid, false, 'throttling does not blame the password');
    assert.equal(fieldState('delete-2fa-code').invalid, false, 'throttling does not blame the code');
});

test('correcting the flagged code clears its invalid flag and the message', async () => {
    await submit({ error: { message: 'Invalid 2FA code', code: 401 } });
    assert.equal(fieldState('delete-2fa-code').invalid, true, 'precondition: the code field is flagged');

    const code = document.getElementById('delete-2fa-code');
    code.value = '123456';
    code.dispatchEvent(new win.Event('input', { bubbles: true }));

    const s = fieldState('delete-2fa-code');
    assert.equal(s.invalid, false, 'aria-invalid is removed on correction');
    assert.equal(s.associated, false, 'a stale aria-describedby link is not left behind');
    assert.equal(errorText(), '', 'the inline error clears on correction');
});

/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): the Add Passkey form reported an empty
 * Device Name only through #add-passkey-error. The offending control kept no
 * aria-invalid, no aria-describedby link to the visible message, and focus
 * stayed on the submit button. That validation failure now goes through the
 * shared flagFieldError/clearFieldError helper.
 *
 * Scalar/attribute assertions only; no happy-dom DOM deep-diff. These must
 * fail against the unfixed source.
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
win.PublicKeyCredential = function () {};
win.showToast = () => {};

await import('../../src/js/api.js');
const { handleAddPasskey } = await import(
    '../../src/js/settings/security/passkeys.js?passkey-field-error-link'
);

function mount() {
    document.body.innerHTML = `
        <form id="add-passkey-form">
            <input type="text" id="passkey-device-name" />
            <div class="error-message" id="add-passkey-error" role="alert" aria-live="assertive"></div>
            <button type="submit">Continue</button>
        </form>
    `;
}

function state() {
    const field = document.getElementById('passkey-device-name');
    const error = document.getElementById('add-passkey-error');
    const describedBy = field.getAttribute('aria-describedby') || '';
    const associated = describedBy.split(/\s+/).filter(Boolean)
        .some((id) => document.getElementById(id) === error);
    return {
        errorText: (error.textContent || '').trim(),
        invalid: field.getAttribute('aria-invalid') === 'true',
        associated,
        announced: error.getAttribute('role') === 'alert',
        focused: document.activeElement === field,
    };
}

async function submit() {
    await handleAddPasskey({
        preventDefault() {},
        target: document.getElementById('add-passkey-form'),
    });
}

test('an empty device name is flagged, linked, announced and focused', async () => {
    mount();
    document.querySelector('#add-passkey-form button[type="submit"]').focus();
    await submit();
    const s = state();
    assert.equal(s.errorText, 'Please enter a device name.', 'specific reason stays visible');
    assert.equal(s.invalid, true, 'the offending field must be aria-invalid');
    assert.equal(s.associated, true,
        'aria-describedby must resolve to the element holding the visible error');
    assert.equal(s.announced, true, 'the error must be announced via role=alert');
    assert.equal(s.focused, true, 'focus must move to the failing control');
});

test('correcting the device name clears the flag and the inline error', async () => {
    mount();
    await submit();
    assert.equal(state().invalid, true, 'precondition: field flagged invalid');

    const field = document.getElementById('passkey-device-name');
    field.value = 'My Laptop';
    field.dispatchEvent(new win.Event('input', { bubbles: true }));
    const s = state();
    assert.equal(s.invalid, false, 'aria-invalid must be removed on correction');
    assert.equal(s.errorText, '', 'the inline error must clear on correction');
    assert.equal(s.associated, false, 'the stale describedby link must be removed');
});

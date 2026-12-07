// A11y regression (WCAG 3.3.1 / 4.1.2): the Settings 2FA confirm and disable
// forms used to report client-side validation failures only in a form-level
// .error-message node. The offending control was never flagged aria-invalid,
// never referenced the message via aria-describedby, kept focus on the submit
// button, and stayed invalid after the user corrected it.
//
// Scalar/boolean assertions on the rendered ARIA state only: no happy-dom deep
// diffs. These must fail on the unfixed source.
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
globalThis.Event = win.Event;

const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleConfirm2FA, handleDisable2FA } = await import(
    '../../src/js/settings/security/twofa.js?field-error-link'
);

function mount() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.AppState = win.AppState;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    document.body.innerHTML = `
        <div id="2fa-status"></div>
        <button id="setup-2fa-btn"></button>
        <div id="2fa-actions"></div>
        <div id="2fa-setup-container" class="hidden">
            <img id="2fa-qr-code" alt="2FA QR Code" />
            <code id="2fa-secret"></code>
            <div id="backup-codes-section" class="hidden"><div id="backup-codes-list"></div></div>
            <input id="2fa-confirm-code" />
            <div class="error-message" id="2fa-error"></div>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <input id="disable-2fa-password" />
            <input id="disable-2fa-code" />
            <div class="error-message" id="disable-2fa-error"></div>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://plexichat.example';
    PlexiAPI.confirm2FA = async () => ({});
    PlexiAPI.disable2FA = async () => ({});
    toasts.length = 0;
}

/** Scalar snapshot of a field's error association state. */
function state(fieldId, errorId) {
    const field = document.getElementById(fieldId);
    const error = document.getElementById(errorId);
    const describedBy = field.getAttribute('aria-describedby') || '';
    const resolved = describedBy.split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    return {
        invalid: field.getAttribute('aria-invalid') === 'true',
        describedBy,
        associated: resolved.includes(error),
        errorText: error.textContent.trim(),
        announced: error.getAttribute('role') === 'alert',
        focused: document.activeElement === field,
    };
}

test('a malformed confirm code is flagged, announced, linked and focused', async () => {
    mount();
    document.getElementById('2fa-confirm-code').value = '123';
    const submit = document.createElement('button');
    submit.type = 'submit';
    document.getElementById('2fa-setup-container').appendChild(submit);
    submit.focus();

    await handleConfirm2FA({ preventDefault() {} });

    const s = state('2fa-confirm-code', '2fa-error');
    assert.equal(s.errorText, 'Please enter a 6-digit code from your authenticator app',
        'the specific reason is visible');
    assert.equal(s.invalid, true, 'the code field must be flagged aria-invalid=true');
    assert.equal(s.associated, true,
        'aria-describedby must resolve to the element holding the visible error');
    assert.equal(s.announced, true, 'the error must be announced via role=alert');
    assert.equal(s.focused, true, 'focus must move to the first invalid field');
});

test('correcting the confirm code clears the invalid state and its error', async () => {
    mount();
    const field = document.getElementById('2fa-confirm-code');
    field.value = '123';
    await handleConfirm2FA({ preventDefault() {} });
    assert.equal(state('2fa-confirm-code', '2fa-error').invalid, true,
        'precondition: the field is flagged invalid');

    field.value = '123456';
    field.dispatchEvent(new win.Event('input', { bubbles: true }));

    const cleared = state('2fa-confirm-code', '2fa-error');
    assert.equal(cleared.invalid, false, 'aria-invalid must be removed on correction');
    assert.equal(cleared.errorText, '', 'the inline error must clear on correction');
    assert.equal(cleared.associated, false,
        'a stale aria-describedby link must not be left behind');
});

test('a missing disable password is flagged, announced, linked and focused', async () => {
    mount();
    document.getElementById('disable-2fa-code').value = '123456';

    await handleDisable2FA({ preventDefault() {} });

    const s = state('disable-2fa-password', 'disable-2fa-error');
    assert.equal(s.errorText, 'Password is required', 'the specific reason is visible');
    assert.equal(s.invalid, true, 'the password field must be flagged invalid');
    assert.equal(s.associated, true, 'aria-describedby must resolve to the visible error');
    assert.equal(s.announced, true, 'the error must be announced via role=alert');
    assert.equal(s.focused, true, 'focus must move to the first invalid field');
});

test('a missing disable code is linked to the code field, not the password', async () => {
    mount();
    document.getElementById('disable-2fa-password').value = 'secret';

    await handleDisable2FA({ preventDefault() {} });

    const code = state('disable-2fa-code', 'disable-2fa-error');
    const password = state('disable-2fa-password', 'disable-2fa-error');
    assert.equal(code.errorText, '2FA code is required', 'the specific reason is visible');
    assert.equal(code.invalid, true, 'the code field must be flagged invalid');
    assert.equal(code.associated, true, 'the code field references the visible error');
    assert.equal(code.focused, true, 'focus must move to the code field');
    assert.equal(password.associated, false, 'the valid password must stay unflagged');
});

test('correcting a flagged disable field clears its error immediately', async () => {
    mount();
    await handleDisable2FA({ preventDefault() {} });
    assert.equal(state('disable-2fa-password', 'disable-2fa-error').invalid, true,
        'precondition: the password field is flagged');

    const password = document.getElementById('disable-2fa-password');
    password.value = 'secret';
    password.dispatchEvent(new win.Event('input', { bubbles: true }));

    const cleared = state('disable-2fa-password', 'disable-2fa-error');
    assert.equal(cleared.invalid, false, 'aria-invalid must be removed on correction');
    assert.equal(cleared.errorText, '', 'the inline error must clear on correction');
    assert.equal(cleared.associated, false, 'the stale describedby link must be removed');
});

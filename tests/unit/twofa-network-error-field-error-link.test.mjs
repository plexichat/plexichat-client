/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): handleConfirm2FA() linked #2fa-error to
 * #2fa-confirm-code for a malformed code and for a server rejection, but a
 * network/fetch failure (PlexiAPI.confirm2FA rejects) only wrote the inline
 * error text. The offending control stayed unflagged, unlinked and unfocused
 * while its sibling failure branches used the field-error contract.
 *
 * Scalar / attribute assertions only: no happy-dom DOM deep diffs. API and
 * toast collaborators are plain stubs.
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
globalThis.Event = win.Event;

const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleConfirm2FA } = await import(
    '../../src/js/settings/security/twofa.js?network-error-field-link'
);

function mount() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.Event = win.Event;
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
            <div id="backup-codes-section" class="hidden">
                <div id="backup-codes-list"></div>
            </div>
            <form id="confirm-2fa-form">
                <input id="2fa-confirm-code" />
                <div class="error-message" id="2fa-error"></div>
                <button type="submit">Verify</button>
            </form>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <input id="disable-2fa-password" />
            <input id="disable-2fa-code" />
            <div class="error-message" id="disable-2fa-error"></div>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://plexichat.example';
    document.getElementById('2fa-confirm-code').value = '123456';
    toasts.length = 0;
}

/** Scalar snapshot of the confirm field's error-association state. */
function state() {
    const field = document.getElementById('2fa-confirm-code');
    const error = document.getElementById('2fa-error');
    const tokens = (field.getAttribute('aria-describedby') || '')
        .split(/\s+/).filter(Boolean);
    return {
        errorText: (error.textContent || '').trim(),
        role: error.getAttribute('role'),
        invalid: field.getAttribute('aria-invalid') === 'true',
        linked: tokens.includes('2fa-error'),
        resolves: tokens.every((id) => Boolean(document.getElementById(id))),
        focused: document.activeElement === field,
    };
}

test('a network failure flags and links the code field to the visible error', async () => {
    mount();
    PlexiAPI.confirm2FA = async () => { throw new Error('offline'); };

    await handleConfirm2FA({ preventDefault() {} });

    const s = state();
    assert.equal(s.errorText, 'Failed to confirm 2FA: offline',
        'the specific network reason stays visible');
    assert.equal(s.role, 'alert', 'the visible error is announced via role=alert');
    assert.equal(s.invalid, true, 'the code field is flagged aria-invalid=true');
    assert.equal(s.linked, true, 'aria-describedby links the field to #2fa-error');
    assert.equal(s.resolves, true, 'every referenced id resolves to a live node');
    assert.equal(s.focused, true, 'focus moves to the offending code field');
});

test('correcting a network-failed code clears the invalid state, link and error', async () => {
    mount();
    PlexiAPI.confirm2FA = async () => { throw new Error('offline'); };
    await handleConfirm2FA({ preventDefault() {} });
    assert.equal(state().invalid, true, 'precondition: the field is flagged');

    const field = document.getElementById('2fa-confirm-code');
    field.value = '654321';
    field.dispatchEvent(new win.Event('input', { bubbles: true }));

    const cleared = state();
    assert.equal(cleared.invalid, false, 'aria-invalid is removed on correction');
    assert.equal(cleared.errorText, '', 'the inline error clears on correction');
    assert.equal(cleared.linked, false, 'a stale aria-describedby token is not left behind');
});

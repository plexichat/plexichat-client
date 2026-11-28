/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): handleConfirm2FA() flagged and linked
 * #2fa-confirm-code when the client found a malformed code, but a *server*
 * rejection ({error} from confirm2FA) only wrote the inline error text. The
 * offending control was left unflagged, unlinked, unfocused and stayed invalid
 * after correction. The async rejection must use the same field-error contract
 * as its sibling client-validation branch.
 *
 * Scalar / attribute assertions only: no happy-dom DOM deep diffs. All API
 * collaborators are plain stubs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleConfirm2FA } = await import(
    '../../src/js/settings/security/twofa.js'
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
    const form = document.getElementById('confirm-2fa-form');
    form.querySelector('button[type="submit"]').focus();
    return form;
}

/** Scalar snapshot of the code field's error-association state. */
function state() {
    const field = document.getElementById('2fa-confirm-code');
    const error = document.getElementById('2fa-error');
    const describedBy = field.getAttribute('aria-describedby') || '';
    const associated = describedBy.split(/\s+/).filter(Boolean)
        .includes('2fa-error');
    return {
        errorText: (error.textContent || '').trim(),
        role: error.getAttribute('role'),
        invalid: field.getAttribute('aria-invalid') === 'true',
        associated,
        focused: document.activeElement === field,
    };
}

test('a server-rejected code is flagged, announced, linked and focused', async () => {
    mount();
    PlexiAPI.confirm2FA = async () => ({
        error: { code: 401, message: 'Server rejected the code' },
    });

    await handleConfirm2FA({ preventDefault() {} });

    const s = state();
    assert.equal(s.errorText,
        'Invalid code. Make sure you entered the code from your authenticator app.',
        'the specific reason stays visible');
    assert.equal(s.role, 'alert', 'the visible error is announced via role=alert');
    assert.equal(s.invalid, true, 'the code field must be flagged aria-invalid=true');
    assert.equal(s.associated, true,
        'aria-describedby must link the code field to the visible error');
    assert.equal(s.focused, true, 'focus must move to the offending code field');
});

test('a bad-format server rejection uses the same field contract', async () => {
    mount();
    PlexiAPI.confirm2FA = async () => ({
        error: { code: 400, message: 'Invalid input' },
    });

    await handleConfirm2FA({ preventDefault() {} });

    const s = state();
    assert.equal(s.errorText, 'Invalid code format', 'the specific reason is visible');
    assert.equal(s.invalid, true, 'the code field is flagged');
    assert.equal(s.associated, true, 'the code field references the visible error');
    assert.equal(s.focused, true, 'focus moves to the code field');
});

test('correcting a server-rejected code clears the invalid state and error', async () => {
    mount();
    PlexiAPI.confirm2FA = async () => ({
        error: { code: 401, message: 'Server rejected the code' },
    });
    await handleConfirm2FA({ preventDefault() {} });
    assert.equal(state().invalid, true, 'precondition: the code field is flagged');

    const field = document.getElementById('2fa-confirm-code');
    field.value = '654321';
    field.dispatchEvent(new win.Event('input', { bubbles: true }));

    const cleared = state();
    assert.equal(cleared.invalid, false, 'aria-invalid is removed on correction');
    assert.equal(cleared.errorText, '', 'the inline error clears on correction');
    assert.equal(cleared.associated, false,
        'a stale aria-describedby link is not left behind');
});

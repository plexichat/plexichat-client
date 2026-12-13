/**
 * A11y regression (WCAG 3.3.1 / 4.1.2), after the login-401 and confirm-2FA
 * fixes: handleDisable2FA() flagged the missing-field paths, but a *server*
 * rejection ({error} from disable2FA) only wrote the banner text -- focus
 * stayed on the re-enabled submit button and neither credential was
 * identified as the one to fix. The disable route's 401s are distinguishable
 * ("Invalid password" vs "Invalid 2FA code"), so only the named field is
 * flagged; a generic 401 that names neither flags both (like login) and
 * focuses the password field. A 429 (too many attempts) or 500 stays
 * banner-only rather than marking a field that may be correct.
 *
 * Scalar / attribute assertions only: no happy-dom DOM deep diffs.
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

const { handleDisable2FA } = await import(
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
            <input id="2fa-confirm-code" />
            <div class="error-message" id="2fa-error"></div>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <form id="disable-2fa-form">
                <input id="disable-2fa-password" />
                <input id="disable-2fa-code" />
                <div class="error-message" id="disable-2fa-error"></div>
                <button type="submit">Disable 2FA</button>
            </form>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://plexichat.example';
    document.getElementById('disable-2fa-password').value = 'secret';
    document.getElementById('disable-2fa-code').value = '123456';
    const form = document.getElementById('disable-2fa-form');
    form.querySelector('button[type="submit"]').focus();
    return form;
}

/** Scalar snapshot of one disable-form field's error-association state. */
function state(fieldId) {
    const field = document.getElementById(fieldId);
    const describedBy = field.getAttribute('aria-describedby') || '';
    return {
        invalid: field.getAttribute('aria-invalid') === 'true',
        associated: describedBy.split(/\s+/).filter(Boolean)
            .includes('disable-2fa-error'),
        focused: document.activeElement === field,
    };
}

function errorText() {
    return (document.getElementById('disable-2fa-error').textContent || '').trim();
}

async function submit(error) {
    const form = mount();
    PlexiAPI.disable2FA = async () => ({ error });
    await handleDisable2FA({ preventDefault() {}, target: form });
}

test('a 401 naming the password flags only the password field and focuses it', async () => {
    await submit({ code: 401, message: 'Invalid password' });

    assert.equal(errorText(), 'Invalid password', 'the specific reason stays visible');
    assert.deepEqual(state('disable-2fa-password'),
        { invalid: true, associated: true, focused: true },
        'password field flagged, linked and focused');
    assert.deepEqual(state('disable-2fa-code'),
        { invalid: false, associated: false, focused: false },
        'code field left clean');
});

test('a 401 naming the code flags only the code field and focuses it', async () => {
    await submit({ code: 401, message: 'Invalid 2FA code' });

    assert.equal(errorText(), 'Invalid 2FA code', 'the specific reason stays visible');
    assert.deepEqual(state('disable-2fa-code'),
        { invalid: true, associated: true, focused: true },
        'code field flagged, linked and focused');
    assert.deepEqual(state('disable-2fa-password'),
        { invalid: false, associated: false, focused: false },
        'password field left clean');
});

test('a generic 401 flags both fields and focuses the password (first) field', async () => {
    await submit({ code: 401, message: 'Server rejected the request' });

    assert.equal(errorText(), 'Invalid password or 2FA code',
        'the ambiguous copy is preserved for unattributed 401s');
    assert.deepEqual(state('disable-2fa-password'),
        { invalid: true, associated: true, focused: true },
        'password field flagged, linked and focused');
    assert.deepEqual(state('disable-2fa-code'),
        { invalid: true, associated: true, focused: false },
        'code field flagged and linked, not focused');
});

test('correcting a server-rejected password clears its invalid flag', async () => {
    await submit({ code: 401, message: 'Invalid password' });
    assert.equal(state('disable-2fa-password').invalid, true,
        'precondition: the password field is flagged');

    const field = document.getElementById('disable-2fa-password');
    field.value = 'secret2';
    field.dispatchEvent(new win.Event('input', { bubbles: true }));

    assert.equal(state('disable-2fa-password').invalid, false,
        'aria-invalid is removed on correction');
    assert.equal(state('disable-2fa-password').associated, false,
        'a stale aria-describedby link is not left behind');
    assert.equal(errorText(), '', 'the inline error clears on correction');
});

test('a 429 stays banner-only and flags no field', async () => {
    await submit({ code: 429, message: 'Too many attempts; try again later' });

    assert.equal(errorText(), 'Too many attempts; try again later',
        '429 announced in the banner');
    assert.deepEqual(state('disable-2fa-password'),
        { invalid: false, associated: false, focused: false },
        'password field left clean on 429');
    assert.deepEqual(state('disable-2fa-code'),
        { invalid: false, associated: false, focused: false },
        'code field left clean on 429');
    assert.equal(document.querySelector('#disable-2fa-form [type="submit"]').disabled, false,
        '429: submit re-enabled after failure');
});

test('a 500 stays banner-only and flags no field', async () => {
    await submit({ code: 500, message: 'Internal server error' });

    assert.equal(errorText(), 'Internal server error', '500 announced in the banner');
    assert.equal(state('disable-2fa-password').invalid, false,
        'password field left clean on 500');
    assert.equal(state('disable-2fa-code').invalid, false,
        'code field left clean on 500');
});

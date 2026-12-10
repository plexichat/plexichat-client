/**
 * 2FA panel swaps must not strand keyboard focus.
 *
 * showDisable2FA()/cancelDisable2FA()/handleCancel2FA() hide the panel that
 * contains the control the user just activated and reveal another one. Hiding
 * the focused element's ancestor drops focus to <body> in every browser, so
 * the user was left at the top of the settings page and had to Tab all the way
 * back to the revealed form. The swap now hands focus to the first field of
 * the revealed panel (or back to the action that replaced it).
 *
 * Assertions are scalar (activeElement id, class flags, input values) -- no
 * happy-dom DOM deep diffs.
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
win.showToast = () => {};
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.renderSpinner = (size) => `<span class="spinner ${size}"></span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { showDisable2FA, cancelDisable2FA, handleCancel2FA } = await import(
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
        <div id="2fa-actions">
            <button class="btn btn-secondary" id="setup-2fa-btn">Enable 2FA</button>
        </div>
        <div id="2fa-setup-container" class="hidden">
            <img id="2fa-qr-code" alt="2FA QR Code" />
            <code id="2fa-secret"></code>
            <div id="backup-codes-section" class="hidden">
                <div id="backup-codes-list"></div>
            </div>
            <form id="confirm-2fa-form">
                <input id="2fa-confirm-code" />
                <div id="2fa-error"></div>
                <button type="button" id="cancel-2fa-btn">Cancel</button>
            </form>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <form id="disable-2fa-form">
                <input id="disable-2fa-password" />
                <input id="disable-2fa-code" />
                <div id="disable-2fa-error"></div>
                <button type="button" id="cancel-disable-2fa-btn">Cancel</button>
            </form>
        </div>
    `;
}

test('opening the disable panel moves focus into its first field', () => {
    mount();
    const setupBtn = document.getElementById('setup-2fa-btn');
    setupBtn.focus();
    assert.equal(document.activeElement === setupBtn, true, 'action focused before the swap');

    showDisable2FA();

    assert.equal(
        document.getElementById('2fa-actions').classList.contains('hidden'),
        true,
        'the action panel that held focus is hidden',
    );
    assert.equal(
        document.getElementById('2fa-disable-container').classList.contains('hidden'),
        false,
        'the disable form is revealed',
    );
    assert.equal(
        document.activeElement?.id,
        'disable-2fa-password',
        'focus lands on the revealed form instead of falling to <body>',
    );
});

test('cancelling the disable form returns focus to the revealed action', () => {
    mount();
    showDisable2FA();
    const password = document.getElementById('disable-2fa-password');
    const code = document.getElementById('disable-2fa-code');
    const cancel = document.getElementById('cancel-disable-2fa-btn');
    password.value = 'typed-password';
    code.value = '123456';
    cancel.focus();

    cancelDisable2FA();

    assert.equal(
        document.getElementById('2fa-disable-container').classList.contains('hidden'),
        true,
        'the form is hidden again',
    );
    assert.equal(
        document.getElementById('2fa-actions').classList.contains('hidden'),
        false,
        'the action panel is revealed',
    );
    assert.equal(password.value, '', 'the abandoned password is cleared');
    assert.equal(code.value, '', 'the abandoned code is cleared');
    assert.equal(
        document.activeElement?.id,
        'setup-2fa-btn',
        'focus returns to the action, not to a hidden Cancel button',
    );
});

test('cancelling 2FA setup returns focus to the revealed action', () => {
    mount();
    document.getElementById('2fa-actions').classList.add('hidden');
    const setup = document.getElementById('2fa-setup-container');
    setup.classList.remove('hidden');
    const code = document.getElementById('2fa-confirm-code');
    const cancel = document.getElementById('cancel-2fa-btn');
    code.value = '123456';
    cancel.focus();

    handleCancel2FA();

    assert.equal(setup.classList.contains('hidden'), true, 'the setup panel is hidden');
    assert.equal(
        document.getElementById('2fa-actions').classList.contains('hidden'),
        false,
        'the action panel is revealed',
    );
    assert.equal(code.value, '', 'the abandoned code is cleared');
    assert.equal(
        document.activeElement?.id,
        'setup-2fa-btn',
        'focus returns to the action after the setup cancel',
    );
});

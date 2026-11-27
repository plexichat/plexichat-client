/**
 * Regression (WCAG 3.3.1/3.3.2/4.1.3): a failed delete-account submit showed
 * its inline #delete-account-error alert but left the offending credential
 * field unflagged, unlinked and unfocused. The shared form-field-errors helper
 * now flags #delete-password with aria-invalid, links the alert via
 * aria-describedby, moves focus there and clears on correction.
 * Scalar/attribute assertions only — happy-dom DOM objects are never deep-diffed.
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
                <div id="delete-account-error" role="alert" aria-live="assertive"></div>
                <button type="submit">Confirm Deletion</button>
            </form>
        </div>
    `;
    document.getElementById('delete-password').value = 'wrong';
    document.getElementById('delete-2fa-code').value = '';
    setupDeleteAccount();
    return document.getElementById('delete-account-form');
}

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('invalid password validation error is linked to and focuses the password field', async () => {
    const form = mount();
    const original = PlexiAPI.deleteAccount;
    PlexiAPI.deleteAccount = async () => ({ error: { message: 'Invalid password', code: 401 } });
    try {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
        await tick();
        const field = document.getElementById('delete-password');
        const error = document.getElementById('delete-account-error');
        assert.match(error.textContent, /Invalid password/i, 'inline error explains what failed');
        assert.equal(error.getAttribute('role'), 'alert', 'error is announced');
        assert.equal(field.getAttribute('aria-invalid'), 'true', 'offending field flagged invalid');
        const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        assert.equal(ids.includes('delete-account-error'), true, 'error linked via aria-describedby');
        assert.equal(document.activeElement === field, true, 'focus moves to offending field');
    } finally {
        PlexiAPI.deleteAccount = original;
    }
});

test('correcting the password clears the inline error and its field linkage', async () => {
    const form = mount();
    const original = PlexiAPI.deleteAccount;
    PlexiAPI.deleteAccount = async () => ({ error: { message: 'Invalid password', code: 401 } });
    try {
        form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
        await tick();
        const field = document.getElementById('delete-password');
        field.value = 'correct-now';
        field.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.equal(document.getElementById('delete-account-error').textContent, '', 'inline error cleared');
        assert.equal(field.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
        const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        assert.equal(ids.includes('delete-account-error'), false, 'aria-describedby link removed');
    } finally {
        PlexiAPI.deleteAccount = original;
    }
});

test('delete.js uses the shared form-field-errors helper for field linkage', () => {
    const src = readFileSync(
        new URL('../../src/js/settings/account/delete.js', import.meta.url), 'utf8'
    );
    assert.match(src, /from '\.\.\/\.\.\/app\/form-field-errors\.js'/, 'imports the shared helper');
    assert.match(src, /flagFieldError\('delete-password', 'delete-account-error'/,
        'flags the offending password field');
});

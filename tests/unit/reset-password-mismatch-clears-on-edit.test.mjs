/**
 * WCAG 3.3.1 / 4.1.2 - stale error state on the reset-password form.
 *
 * A mismatch flagged #confirm-password with aria-invalid and tied it to the
 * assertive #error-message. Nothing ever cleared that state when the user
 * corrected the value: until the next submit the field kept reading as
 * invalid and the screen reader kept re-announcing an error that no longer
 * applied. login.js and register.js already drop their inline error on the
 * first correction; the reset page must do the same.
 *
 * Assertions stay scalar/boolean: no deep-diffing of happy-dom nodes (see
 * scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../../src');

const BROWSER_GLOBALS = [
    'document', 'navigator', 'location', 'history',
    'localStorage', 'sessionStorage', 'Event', 'CustomEvent', 'HTMLElement',
];

function installBrowserGlobals(win) {
    const define = (key, value) => {
        try {
            Object.defineProperty(globalThis, key, {
                value, writable: true, configurable: true,
            });
        } catch {
            // Accessor-only builtins cannot always be redefined; skip.
        }
    };
    define('window', win);
    for (const key of BROWSER_GLOBALS) {
        if (win[key] !== undefined) define(key, win[key]);
    }
}

let load = 0;
function importResetScript() {
    load += 1;
    const specifier = `${pathToFileURL(
        resolve(SRC, 'js', 'reset-password-page.js'),
    ).href}?mismatch-clear=${load}`;
    return import(specifier);
}

async function loadPageWithMismatch() {
    const win = new Window({ url: 'https://plexichat.com/reset-password.html' });
    installBrowserGlobals(win);
    win.document.body.innerHTML = `
        <form id="reset-password-form">
            <input id="token" type="text" value="abc123">
            <label for="password">New Password</label>
            <input id="password" type="password" value="Str0ng!Pass">
            <label for="confirm-password">Confirm Password</label>
            <input id="confirm-password" type="password" value="Different!Pass">
            <button id="submit-btn" type="submit">Reset Password</button>
        </form>
        <div id="error-message" role="alert"></div>`;

    // A client-side mismatch must short-circuit before any network call.
    globalThis.fetch = async () => {
        throw new Error('mismatch must not reach the network');
    };

    await importResetScript();

    const form = win.document.getElementById('reset-password-form');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));

    const confirm = win.document.getElementById('confirm-password');
    assert.equal(confirm.getAttribute('aria-invalid'), 'true',
        'precondition: the mismatch flags the confirm field');
    assert.match(confirm.getAttribute('aria-describedby') || '', /error-message/,
        'precondition: the mismatch ties the field to the message');
    assert.match(win.document.getElementById('error-message').textContent, /do not match/i,
        'precondition: the mismatch message is shown');

    return { win, confirm };
}

test('editing the confirm field clears the mismatch error state', async () => {
    const { win, confirm } = await loadPageWithMismatch();

    confirm.value = 'Str0ng!Pass';
    confirm.dispatchEvent(new win.Event('input', { bubbles: true }));

    assert.equal(confirm.getAttribute('aria-invalid'), null,
        'a corrected field must no longer be exposed as invalid');
    assert.equal(
        (confirm.getAttribute('aria-describedby') || '').split(/\s+/).includes('error-message'),
        false,
        'a corrected field must no longer be described by the stale error',
    );
    assert.equal(win.document.getElementById('error-message').textContent, '',
        'the stale mismatch message must be cleared');
});

test('editing the password field clears the mismatch error state too', async () => {
    const { win, confirm } = await loadPageWithMismatch();

    const password = win.document.getElementById('password');
    password.value = 'Different!Pass';
    password.dispatchEvent(new win.Event('input', { bubbles: true }));

    assert.equal(confirm.getAttribute('aria-invalid'), null,
        'changing either half of the pair invalidates the stale mismatch flag');
    assert.equal(win.document.getElementById('error-message').textContent, '',
        'the stale mismatch message must be cleared');
});

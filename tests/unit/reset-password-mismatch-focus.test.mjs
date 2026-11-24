/**
 * WCAG 3.3.1 - error identification on the reset-password form.
 *
 * The form has two visible fields (new password + confirm password). When they
 * disagree it wrote a message into #error-message but left focus on the submit
 * button, so a keyboard or screen-reader user who submitted the form heard
 * nothing about which field to fix. The first invalid control must take focus
 * and be wired to the message on a failed submit.
 *
 * Assertions stay scalar/boolean: no deep-diffing of happy-dom nodes (see
 * scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
    ).href}?mismatch-focus=${load}`;
    return import(specifier);
}

test('password mismatch moves focus to the first invalid field', async () => {
    const win = new Window({ url: 'https://plexichat.com/reset-password.html' });
    installBrowserGlobals(win);
    win.document.body.innerHTML = `
        <form id="reset-password-form">
            <input id="token" type="hidden" value="abc123">
            <label for="password">New Password</label>
            <input id="password" type="password" value="Str0ng!Pass">
            <label for="confirm-password">Confirm Password</label>
            <input id="confirm-password" type="password" value="Different!Pass">
            <button id="submit-btn" type="submit">Reset Password</button>
        </form>
        <div id="error-message"></div>`;

    // A client-side mismatch must short-circuit before any network call.
    globalThis.fetch = async () => {
        throw new Error('mismatch must not reach the network');
    };

    await importResetScript();

    const form = win.document.getElementById('reset-password-form');
    const submit = win.document.getElementById('submit-btn');
    const confirm = win.document.getElementById('confirm-password');

    submit.focus();
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));

    assert.equal(
        win.document.activeElement?.id,
        'confirm-password',
        'focus must leave the submit button and land on the invalid field',
    );
    assert.equal(confirm.getAttribute('aria-invalid'), 'true',
        'the invalid field is exposed as invalid');
    assert.match(confirm.getAttribute('aria-describedby') || '', /error-message/,
        'the invalid field is tied to the error message');
});

test('reset-password error region is announced assertively', () => {
    const html = readFileSync(resolve(SRC, 'reset-password.html'), 'utf8');
    assert.match(
        html,
        /<div[^>]*id="error-message"[^>]*role="alert"/,
        'the form-level error region must be a persistent alert',
    );
});

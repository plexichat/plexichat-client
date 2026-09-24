/**
 * Regression cover for the two standalone password-page scripts.
 *
 * forgot-password-page.js and reset-password-page.js are classic scripts loaded
 * by their HTML page. Both used to wire their listeners straight onto the
 * elements they expect, so evaluating them anywhere their form is absent threw
 * on a null reference and aborted the whole script -- a page mismatch, a
 * stripped form, or a bare import turned into a hard crash. They now return
 * early when a required element is missing.
 *
 * These tests pin both halves of that: importing each file against a document
 * with none of its elements must not throw, and against a document that has
 * them the wiring must still run, so the guard cannot have silently disabled
 * the page.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../../src');

const BROWSER_GLOBALS = [
    'document',
    'navigator',
    'location',
    'history',
    'localStorage',
    'sessionStorage',
    'Event',
    'CustomEvent',
    'HTMLElement',
];

function installBrowserGlobals(win) {
    const define = (key, value) => {
        try {
            Object.defineProperty(globalThis, key, {
                value,
                writable: true,
                configurable: true,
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

function loadPage(url) {
    const win = new Window({ url });
    installBrowserGlobals(win);
    load += 1;
    return win;
}

async function importPageScript(file) {
    const specifier = `${pathToFileURL(resolve(SRC, 'js', file)).href}?page-wiring=${load}`;
    return import(specifier);
}

function tick() {
    return new Promise((resolveTick) => {
        setTimeout(resolveTick, 0);
    });
}

test('page scripts survive a document without their elements', async () => {
    loadPage('https://plexichat.com/blank.html');

    // An empty document: every getElementById returns null.
    await assert.doesNotReject(() => importPageScript('forgot-password-page.js'));
    await assert.doesNotReject(() => importPageScript('reset-password-page.js'));
});

test('forgot-password wiring submits to the reset-request endpoint', async () => {
    const win = loadPage('https://plexichat.com/forgot-password.html');
    win.document.body.innerHTML = `
        <form id="forgot-password-form">
            <input id="email" value="user@example.com">
            <button id="submit-btn" type="submit">Send Reset Token</button>
        </form>
        <div id="error-message"></div>
        <div id="success-message"></div>`;

    const calls = [];
    globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return { ok: true, json: async () => ({}) };
    };

    await importPageScript('forgot-password-page.js');

    const form = win.document.getElementById('forgot-password-form');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await tick();

    assert.equal(calls.length, 1, 'the submit listener must run');
    assert.match(calls[0].url, /\/api\/v1\/auth\/password-reset\/request$/);
    assert.match(calls[0].options.body, /user@example\.com/);
    assert.equal(
        win.document.getElementById('success-message').textContent,
        'If an account exists with that email, a reset token has been sent.',
    );
});

test('reset-password wiring reads the token and submits to confirm', async () => {
    const win = loadPage('https://plexichat.com/reset-password.html');
    win.location.hash = '#token=abc123';
    win.document.body.innerHTML = `
        <form id="reset-password-form">
            <input id="token" value="">
            <input id="password" type="password" value="hunter2!">
            <input id="confirm-password" type="password" value="hunter2!">
            <button id="submit-btn" type="submit">Reset Password</button>
        </form>
        <div id="error-message"></div>`;

    const calls = [];
    globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        // Answer with an error so the success path does not navigate away.
        return { ok: true, json: async () => ({ error: { message: 'stop here' } }) };
    };

    await importPageScript('reset-password-page.js');

    // The token is taken from the fragment and the fragment is scrubbed.
    assert.equal(win.document.getElementById('token').value, 'abc123');
    assert.equal(win.location.hash, '');

    const form = win.document.getElementById('reset-password-form');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await tick();

    assert.equal(calls.length, 1, 'the submit listener must run');
    assert.match(calls[0].url, /\/api\/v1\/auth\/password-reset\/confirm$/);
    assert.match(calls[0].options.body, /abc123/);
});

test('the pages define every id their script wires up', () => {
    const expectations = {
        'forgot-password.html': [
            'forgot-password-form',
            'error-message',
            'success-message',
            'submit-btn',
            'email',
        ],
        'reset-password.html': [
            'reset-password-form',
            'error-message',
            'submit-btn',
            'token',
            'password',
            'confirm-password',
        ],
    };
    for (const [page, ids] of Object.entries(expectations)) {
        const html = readFileSync(resolve(SRC, page), 'utf8');
        for (const id of ids) {
            assert.match(
                html,
                new RegExp(`id="${id}"`),
                `${page} must define #${id}, or its script now does nothing`,
            );
        }
    }
});

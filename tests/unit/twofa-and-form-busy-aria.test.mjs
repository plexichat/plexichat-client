/**
 * Regression: 2FA submit busy fences and form-level aria-busy.
 *
 * handleDisable2FA()/handleConfirm2FA() had a try/catch for network failures
 * but no re-entry guard, no disabled / aria-busy / busy label while the
 * request was in flight, and no finally cleanup. The login, login-2FA,
 * register and feedback forms disabled their submit button but never marked
 * the form itself aria-busy.
 *
 * Every assertion is scalar / boolean: no happy-dom deep diffs.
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
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.renderSpinner = (size) => `<span class="spinner ${size}"></span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleDisable2FA, handleConfirm2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

function mount(kind) {
    // Re-bind globals at point of use so this file is independent of test order.
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.AppState = win.AppState;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;

    const setupCredentials = `
        <img id="2fa-qr-code" alt="2FA QR Code" />
        <code id="2fa-secret"></code>
        <div id="backup-codes-section" class="hidden">
            <div id="backup-codes-list"></div>
        </div>
    `;
    if (kind === 'confirm') {
        document.body.innerHTML = `
            <form id="confirm-2fa-form">
                <input id="2fa-confirm-code" />
                <div id="2fa-error"></div>
                <button type="submit">Verify</button>
            </form>
            <div id="2fa-status"></div>
            <button id="setup-2fa-btn"></button>
            <div id="2fa-actions"></div>
            <div id="2fa-setup-container" class="hidden">${setupCredentials}</div>
        `;
    } else {
        document.body.innerHTML = `
            <form id="disable-2fa-form">
                <input id="disable-2fa-password" />
                <input id="disable-2fa-code" />
                <div id="disable-2fa-error"></div>
                <button type="submit">Disable</button>
            </form>
            <div id="2fa-status"></div>
            <button id="setup-2fa-btn"></button>
            <div id="2fa-actions"></div>
            <div id="2fa-disable-container" class="hidden">${setupCredentials}</div>
        `;
    }
    PlexiAPI.baseUrl = 'https://plexichat.example';
    const form = document.getElementById(
        kind === 'confirm' ? 'confirm-2fa-form' : 'disable-2fa-form'
    );
    return { form, button: form.querySelector('button[type="submit"]') };
}

async function exercise(kind, handler, apiMethod, fail) {
    const { form, button } = mount(kind);
    let calls = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const originalRequest = PlexiAPI[apiMethod];
    const originalStatus = PlexiAPI.get2FAStatus;

    PlexiAPI.get2FAStatus = async () => ({ enabled: false });
    PlexiAPI[apiMethod] = () => { calls++; return gate; };

    try {
        if (kind === 'confirm') {
            document.getElementById('2fa-confirm-code').value = '123456';
        } else {
            document.getElementById('disable-2fa-password').value = 'pw';
            document.getElementById('disable-2fa-code').value = '123456';
        }

        const event = { target: form, preventDefault() {} };
        const pending = handler(event);
        await Promise.resolve();

        assert.equal(calls, 1, 'one network request started');
        assert.equal(button.disabled, true, 'submit button disabled in flight');
        assert.equal(button.getAttribute('aria-busy'), 'true', 'button aria-busy in flight');
        assert.equal(form.getAttribute('aria-busy'), 'true', 'form aria-busy in flight');
        assert.match(button.textContent, /…/, 'visible busy label present');

        // Enter in a field dispatches submit even while the button is disabled.
        await handler(event);
        assert.equal(calls, 1, 're-entrant submit ignored while in flight');

        release(fail ? Promise.reject(new Error('offline')) : {});
        await pending;

        assert.equal(button.disabled, false, 'button re-enabled after settle');
        assert.equal(button.getAttribute('aria-busy'), null, 'button aria-busy cleared');
        assert.equal(form.getAttribute('aria-busy'), null, 'form aria-busy cleared');
        assert.match(
            button.textContent,
            kind === 'confirm' ? /Verify/ : /Disable/,
            'original label restored'
        );
    } finally {
        PlexiAPI[apiMethod] = originalRequest;
        PlexiAPI.get2FAStatus = originalStatus;
    }
}

test('confirm 2FA fence: busy, re-entry ignored, restored on success', async () => {
    await exercise('confirm', handleConfirm2FA, 'confirm2FA', false);
});

test('confirm 2FA fence: busy state cleared on network failure', async () => {
    await exercise('confirm', handleConfirm2FA, 'confirm2FA', true);
});

test('disable 2FA fence: busy, re-entry ignored, restored on success', async () => {
    await exercise('disable', handleDisable2FA, 'disable2FA', false);
});

test('disable 2FA fence: busy state cleared on network failure', async () => {
    await exercise('disable', handleDisable2FA, 'disable2FA', true);
});

const twofaSrc = readFileSync(
    new URL('../../src/js/settings/security/twofa.js', import.meta.url), 'utf8'
);
const loginSrc = readFileSync(
    new URL('../../src/js/login.js', import.meta.url), 'utf8'
);
const registerSrc = readFileSync(
    new URL('../../src/js/register.js', import.meta.url), 'utf8'
);
const feedbackSrc = readFileSync(
    new URL('../../src/js/settings/feedback/index.js', import.meta.url), 'utf8'
);

test('both 2FA handlers source-fence re-entry and clear aria-busy in finally', () => {
    for (const name of ['handleDisable2FA', 'handleConfirm2FA']) {
        const start = twofaSrc.indexOf(`export async function ${name}(e) {`);
        assert.notEqual(start, -1, `${name} exists`);
        const next = twofaSrc.indexOf('export ', start + 10);
        const fn = twofaSrc.slice(start, next === -1 ? undefined : next);
        assert.match(fn, /if \(submitBtn\?\.disabled\) return/);
        assert.match(fn, /submitBtn\.setAttribute\('aria-busy', 'true'\)/);
        assert.match(fn, /form\?\.setAttribute\?\.\('aria-busy', 'true'\)/);
        assert.match(fn, /finally \{/);
        assert.match(fn, /form\?\.removeAttribute\?\.\('aria-busy'\)/);
        assert.match(fn, /submitBtn\.removeAttribute\('aria-busy'\)/);
    }
});

test('login and login-2FA forms get form-level aria-busy via setSubmitLoading', () => {
    const at = loginSrc.indexOf('function setSubmitLoading(');
    assert.notEqual(at, -1, 'login setSubmitLoading exists');
    const fn = loginSrc.slice(at, at + 1000);
    // Optional-call spelling is "?.(" -- escaped as \?\. \( -- not "?(" .
    assert.match(fn, /\?\.\('aria-busy', 'true'\)/, 'aria-busy set with ?.(');
    assert.match(fn, /\?\.\('aria-busy'\)/, 'aria-busy cleared with ?.(');
    assert.match(loginSrc, /setSubmitLoading\(\s*true,\s*"login-form"/);
    assert.match(loginSrc, /setSubmitLoading\(\s*false,\s*"login-form"/);
    assert.match(loginSrc, /setSubmitLoading\(\s*true,\s*"twofa-form"/);
    assert.match(loginSrc, /setSubmitLoading\(\s*false,\s*"twofa-form"/);
});

test('register form gets form-level aria-busy via setSubmitLoading', () => {
    const at = registerSrc.indexOf('function setSubmitLoading(');
    assert.notEqual(at, -1, 'register setSubmitLoading exists');
    const fn = registerSrc.slice(at, at + 1000);
    assert.match(fn, /\?\.\('aria-busy', 'true'\)/, 'aria-busy set with ?.(');
    assert.match(fn, /\?\.\('aria-busy'\)/, 'aria-busy cleared with ?.(');
    assert.match(registerSrc, /setSubmitLoading\(\s*true,\s*"register-form"/);
    assert.match(registerSrc, /setSubmitLoading\(\s*false,\s*"register-form"/);
});

test('feedback form gets form-level aria-busy in its submit handler', () => {
    const at = feedbackSrc.indexOf("form?.addEventListener('submit'");
    assert.notEqual(at, -1, 'feedback submit listener exists');
    const handler = feedbackSrc.slice(at);
    assert.match(handler, /form\?\.setAttribute\?\.\('aria-busy', 'true'\)/);
    assert.match(handler, /form\?\.removeAttribute\?\.\('aria-busy'\)/);
});

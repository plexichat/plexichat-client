// Regression: for http(s) the WHATWG URL parser treats a backslash as a slash,
// so `https:\evil.example` normalizes to `https://evil.example/`. The injected
// config and the stored server address are untrusted (a tampered config.js or
// any script/extension that can write localStorage). Every shared validator
// rejected a *leading* `//` / `\\` authority but still accepted an internal
// backslash, so the standalone password pages built a credentialed fetch from
// the look-alike host — shipping the reset token, the new password and the
// account email to an attacker origin. The register prefill likewise persisted
// the poisoned value, infecting the OAuth callback and the other entry pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

import { isValidBootServerUrl } from '../../src/js/app/boot-config.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const shipped = (name) => read(`../../public/js/${name}`);

const THEME_INIT = shipped('theme-init.js');
const CONFIG_BOOTSTRAP = shipped('config-bootstrap.js');
const RESET = shipped('reset-password-page.js');
const FORGOT = shipped('forgot-password-page.js');
const REGISTER_PREFILL = shipped('register-page.js');

const ORIGIN = 'https://host.example';
// A look-alike authority: the scheme is http(s), there is no embedded userinfo
// and no control character, so only an explicit backslash rejection stops it.
const ATTACK = 'https:\\evil.example';

function tick() {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function makeWindow(path, config) {
    const win = new Window({ url: `${ORIGIN}/${path}` });
    if (config) win.PLEXICHAT_CONFIG = config;
    return win;
}

test('the URL parser really does turn the backslash form into an off-origin authority', () => {
    assert.equal(new URL(ATTACK).origin, 'https://evil.example');
});

test('boot-config validator rejects an internal backslash authority', () => {
    assert.equal(isValidBootServerUrl(ATTACK, `${ORIGIN}/app.html`), false);
    assert.equal(isValidBootServerUrl('https://api.example.com', `${ORIGIN}/app.html`), true);
});

test('theme-init and config-bootstrap never publish a backslash authority', () => {
    for (const source of [THEME_INIT, CONFIG_BOOTSTRAP]) {
        const win = makeWindow('login.html', { serverUrl: ATTACK, version: 'a.1.0' });
        assert.doesNotThrow(() => win.eval(source));
        assert.notEqual(win.PLEXICHAT_DEFAULT_SERVER, ATTACK);
        assert.ok(
            !win.PLEXICHAT_DEFAULT_SERVER
                || !win.PLEXICHAT_DEFAULT_SERVER.includes('evil.example'),
            'a look-alike host must not become the default server',
        );
    }
});

async function submitWith(source, formHtml, { configServer, stored } = {}) {
    const win = makeWindow('page.html');
    if (configServer !== undefined) win.PLEXICHAT_CONFIG = { serverUrl: configServer };
    if (stored !== undefined) win.localStorage.setItem('plexichat_server_url', stored);
    win.document.body.innerHTML = formHtml;
    win.alert = () => {};

    let fetchedUrl = '';
    win.fetch = async (url) => {
        fetchedUrl = url;
        return { ok: true, json: async () => ({}) };
    };

    win.eval(source);
    win.document.querySelector('form').dispatchEvent(
        new win.Event('submit', { bubbles: true, cancelable: true }),
    );
    await tick();
    return fetchedUrl;
}

const RESET_FORM = `
    <form id="reset-password-form">
        <input id="token" value="reset-token-123">
        <input id="password" type="password" value="Strong1!pass">
        <input id="confirm-password" type="password" value="Strong1!pass">
        <button id="submit-btn" type="submit">Reset Password</button>
    </form>
    <div id="error-message"></div>`;

const FORGOT_FORM = `
    <form id="forgot-password-form">
        <input id="email" value="user@example.com">
        <button id="submit-btn" type="submit">Send Reset Token</button>
    </form>
    <div id="error-message"></div>
    <div id="success-message"></div>`;

test('reset page never sends the reset token/new password to a backslash authority', async () => {
    for (const opts of [{ configServer: ATTACK }, { stored: ATTACK }]) {
        const url = await submitWith(RESET, RESET_FORM, opts);
        assert.match(url, /^https:\/\/host\.example\/api\/v1\/auth\/password-reset\/confirm$/);
        assert.doesNotMatch(url, /evil\.example/);
    }
});

test('forgot page never sends the account email to a backslash authority', async () => {
    for (const opts of [{ configServer: ATTACK }, { stored: ATTACK }]) {
        const url = await submitWith(FORGOT, FORGOT_FORM, opts);
        assert.match(url, /^https:\/\/host\.example\/api\/v1\/auth\/password-reset\/request$/);
        assert.doesNotMatch(url, /evil\.example/);
    }
});

test('register prefill never displays or persists a backslash authority', () => {
    const win = makeWindow('register.html', { serverUrl: ATTACK });
    win.document.body.innerHTML = `
        <div class="auth-header"><h1></h1><p></p></div>
        <input id="invite-code">
        <input id="server-address">
        <div id="server-address-group"></div>`;

    win.eval(REGISTER_PREFILL);

    assert.equal(win.document.getElementById('server-address').value, '');
    assert.notEqual(win.localStorage.getItem('plexichat_server_url'), ATTACK);
});

test('src and shipped password pages keep the byte-identical hardened gate', () => {
    for (const name of ['reset-password-page.js', 'forgot-password-page.js']) {
        const src = read(`../../src/js/${name}`);
        const pub = shipped(name);
        assert.equal(src, pub, `${name}: src and public copies must be identical`);
        assert.match(src, /candidate\.includes\("\\\\"\)/);
    }
});

// --- OAuth callback: the code + PKCE verifier must not follow a poisoned -----
// --- server address off-origin (prepareFetch only strips cookies/headers, ---
// --- not the request body). --------------------------------------------------

async function runOAuthCallback({ configServer, defaultServer, storedServer } = {}) {
    const params = new URLSearchParams({ code: 'c', state: 's', provider: 'google' });
    const win = new Window({ url: `${ORIGIN}/oauth-callback.html?${params}` });
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.location = win.location;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    if (configServer !== undefined) win.PLEXICHAT_CONFIG = { serverUrl: configServer };
    if (defaultServer !== undefined) win.PLEXICHAT_DEFAULT_SERVER = defaultServer;
    if (storedServer !== undefined) {
        win.localStorage.setItem('plexichat_server_url', storedServer);
    }
    const statusEl = win.document.createElement('div');
    statusEl.id = 'oauth-status';
    win.document.body.appendChild(statusEl);

    const api = { init() {}, _setAccessToken() {}, token: null };
    let fetchedUrl = '';
    globalThis.fetch = async (url) => {
        fetchedUrl = url;
        return { json: async () => ({ token: 'session-token' }) };
    };

    await import(`../../src/js/entry-oauth-callback.js?t=${Math.random()}`);
    win.PlexiAPI = api;
    globalThis.PlexiAPI = api;
    win.document.dispatchEvent(new win.Event('DOMContentLoaded', { bubbles: true }));
    await tick();
    return fetchedUrl;
}

test('OAuth callback ignores a poisoned backslash/protocol-relative config server URL', async () => {
    for (const attack of [ATTACK, '//evil.example']) {
        const url = await runOAuthCallback({
            configServer: attack,
            defaultServer: ORIGIN,
        });
        assert.ok(url, `a callback fetch must still be made for ${attack}`);
        assert.doesNotMatch(url, /evil\.example/);
        assert.ok(url.startsWith(`${ORIGIN}/api/v1/auth/oauth/google/callback`));
    }
});

test('OAuth callback ignores a poisoned stored server address too', async () => {
    const url = await runOAuthCallback({
        storedServer: ATTACK,
        defaultServer: ORIGIN,
    });
    assert.ok(url);
    assert.doesNotMatch(url, /evil\.example/);
});

test('OAuth callback still uses a legitimate configured server URL', async () => {
    const url = await runOAuthCallback({ configServer: 'https://api.example.com' });
    assert.ok(url.startsWith('https://api.example.com/api/v1/auth/oauth/google/callback'));
});

test('OAuth callback source validates every server candidate before use', () => {
    const src = read('../../src/js/entry-oauth-callback.js');
    assert.match(src, /import \{ isValidBootServerUrl \} from '\.\/app\/boot-config\.js';/);
    assert.match(src, /\.filter\(\(candidate\) => isValidBootServerUrl\(candidate\)\)/);
    assert.doesNotMatch(src, /const apiUrl = \(window\.PLEXICHAT_CONFIG\?\.serverUrl \|\| ''\)\.trim\(\)/);
});

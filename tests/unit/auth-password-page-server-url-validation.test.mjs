// The standalone reset/forgot pages build a credentialed fetch from a server
// address taken from runtime config, localStorage or the config bootstrap.
// config-bootstrap.js deliberately validates PLEXICHAT_DEFAULT_SERVER so a
// tampered config cannot become a credential-exfiltration channel, but these
// pages used to read the raw PLEXICHAT_CONFIG.serverUrl (and raw stored values)
// and concatenate it straight into `fetch(..., { credentials: "include" })`.
// A protocol-relative value (`//attacker.example`), an embedded-credential
// value (`https://user:pass@attacker.example`) or a control-char-smuggled
// scheme therefore bypassed that gate and shipped the reset token / new
// password (or the reset request) to an attacker origin. Pin that every source
// is validated with the same rules before it is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const shipped = (name) => readFileSync(
    new URL(`../../public/js/${name}`, import.meta.url),
    'utf8',
);
const srcSource = (name) => readFileSync(
    new URL(`../../src/js/${name}`, import.meta.url),
    'utf8',
);

const RESET = shipped('reset-password-page.js');
const FORGOT = shipped('forgot-password-page.js');

const ORIGIN = 'https://host';

function tick() {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function resetFixture(win) {
    win.document.body.innerHTML = `
        <form id="reset-password-form">
            <input id="token" value="reset-token-123">
            <input id="password" type="password" value="Strong1!pass">
            <input id="confirm-password" type="password" value="Strong1!pass">
            <button id="submit-btn" type="submit">Reset Password</button>
        </form>
        <div id="error-message"></div>`;
}

function forgotFixture(win) {
    win.document.body.innerHTML = `
        <form id="forgot-password-form">
            <input id="email" value="user@example.com">
            <button id="submit-btn" type="submit">Send Reset Token</button>
        </form>
        <div id="error-message"></div>
        <div id="success-message"></div>`;
}

async function submitWith(source, fixture, { configServer, stored } = {}) {
    const win = new Window({ url: `${ORIGIN}/page.html` });
    win.alert = () => {};
    if (configServer !== undefined) {
        win.PLEXICHAT_CONFIG = { serverUrl: configServer };
    }
    if (stored !== undefined) {
        win.localStorage.setItem('plexichat_server_url', stored);
    }
    fixture(win);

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

// --- reset page -------------------------------------------------------------

test('reset page refuses a protocol-relative server URL from tampered config', async () => {
    const url = await submitWith(RESET, resetFixture, {
        configServer: '//attacker.example',
    });
    assert.match(url, /^https:\/\/host\/api\/v1\/auth\/password-reset\/confirm$/);
    assert.doesNotMatch(url, /attacker\.example/);
});

test('reset page refuses embedded credentials in the config server URL', async () => {
    const url = await submitWith(RESET, resetFixture, {
        configServer: 'https://user:pass@attacker.example',
    });
    assert.match(url, /^https:\/\/host\/api\/v1\/auth\/password-reset\/confirm$/);
    assert.doesNotMatch(url, /attacker\.example/);
});

test('reset page refuses a control-character scheme smuggle in config', async () => {
    const url = await submitWith(RESET, resetFixture, {
        configServer: 'https://host\n//attacker.example',
    });
    assert.match(url, /^https:\/\/host\/api\/v1\/auth\/password-reset\/confirm$/);
    assert.doesNotMatch(url, /attacker\.example/);
});

test('reset page also validates a poisoned stored server address', async () => {
    const url = await submitWith(RESET, resetFixture, {
        stored: '\\\\attacker.example',
    });
    assert.match(url, /^https:\/\/host\/api\/v1\/auth\/password-reset\/confirm$/);
    assert.doesNotMatch(url, /attacker\.example/);
});

test('reset page still uses a legitimate configured server URL', async () => {
    const url = await submitWith(RESET, resetFixture, {
        configServer: 'https://api.example.com',
    });
    assert.equal(url, 'https://api.example.com/api/v1/auth/password-reset/confirm');
});

test('reset page skips a malformed config in favour of a valid stored address', async () => {
    const url = await submitWith(RESET, resetFixture, {
        configServer: '//attacker.example',
        stored: 'https://stored.example.com',
    });
    assert.equal(url, 'https://stored.example.com/api/v1/auth/password-reset/confirm');
});

// --- forgot page ------------------------------------------------------------

test('forgot page refuses a protocol-relative server URL from tampered config', async () => {
    const url = await submitWith(FORGOT, forgotFixture, {
        configServer: '//attacker.example',
    });
    assert.match(url, /^https:\/\/host\/api\/v1\/auth\/password-reset\/request$/);
    assert.doesNotMatch(url, /attacker\.example/);
});

test('forgot page refuses embedded credentials in the config server URL', async () => {
    const url = await submitWith(FORGOT, forgotFixture, {
        configServer: 'https://user:pass@attacker.example',
    });
    assert.match(url, /^https:\/\/host\/api\/v1\/auth\/password-reset\/request$/);
    assert.doesNotMatch(url, /attacker\.example/);
});

test('forgot page still uses a legitimate configured server URL', async () => {
    const url = await submitWith(FORGOT, forgotFixture, {
        configServer: 'https://api.example.com',
    });
    assert.equal(url, 'https://api.example.com/api/v1/auth/password-reset/request');
});

// --- shipped copies must stay in sync with the source twins ------------------

test('src and shipped password pages share the validated server-address gate', () => {
    for (const [a, b] of [
        ['reset-password-page.js', 'reset-password-page.js'],
        ['forgot-password-page.js', 'forgot-password-page.js'],
    ]) {
        const src = srcSource(a);
        const pub = shipped(b);
        assert.equal(src, pub, `${a}: src and public copies must be identical`);
        assert.match(src, /function isValidServerUrl\(value\)/);
        assert.match(src, /function resolveServerAddress\(\)/);
        assert.match(src, /var serverAddress = resolveServerAddress\(\);/);
        assert.doesNotMatch(src, /window\.PLEXICHAT_CONFIG\?\.serverUrl \|\| ""/);
    }
});

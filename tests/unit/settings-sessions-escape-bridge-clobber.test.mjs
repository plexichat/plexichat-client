// Regression: settings-sessions.js rendered server-controlled session IP,
// user-agent-derived device name and passkey device name/type into innerHTML
// through `escapeHtmlStr`. That helper guarded on the bare `escapeHtml` global
// but then called the *mutable* `window.escapeHtml` bridge, which ui/index.js
// installs as a plain writable global. A page script or DOM clobbering that
// replaced the bridge with an identity function made every one of those
// templates a stored-XSS sink, and the guard could not detect it (the identity
// function is still a function). The fallback branch (`textContent` ->
// `innerHTML`) was also incomplete: it left quotes intact.
//
// The helper now uses its own DOM-free escaper. The tests below clobber the
// bridge with an identity function BEFORE importing the module, so any
// remaining bridge dependency injects a live element and fails the assertion.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Tampered bridge + bare global: identity functions. Keep the bare global in
// place so the OLD guard (`typeof escapeHtml === 'function'`) would pass and
// then route through the tampered window bridge.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
globalThis.escapeHtml = identity;

const UA_PAYLOAD = '<img data-pwned="ua" src=x onerror="globalThis.__pwnedUa=1">';
const IP_PAYLOAD = '1.2.3.4" data-pwned="ip"><b data-pwned="ip2">';
const PASSKEY_PAYLOAD = '<img data-pwned="pk" src=x onerror="globalThis.__pwnedPk=1">';

globalThis.PlexiAPI = {
    getSessions: async () => [{
        id: 'sess-1',
        current: false,
        user_agent: UA_PAYLOAD,
        ip_address: IP_PAYLOAD,
        last_activity: 1718452800,
    }],
    listPasskeys: async () => [{
        id: 'pk-1',
        device_name: PASSKEY_PAYLOAD,
        device_type: PASSKEY_PAYLOAD,
        created_at: 1718452800000,
    }],
    revokePasskey: async () => ({}),
    renamePasskey: async () => ({}),
};
window.PlexiAPI = globalThis.PlexiAPI;
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
globalThis.prompt = () => null;
window.prompt = globalThis.prompt;
// happy-dom has no WebAuthn; the passkey renderer gates on this global.
window.PublicKeyCredential = class PublicKeyCredential {};

const { loadSessions, loadPasskeys } = await import(
    '../../src/js/modules/settings/settings-sessions.js'
);

function mount() {
    document.body.innerHTML = '<div id="sessions-list"></div><div id="passkey-list"></div>';
}

test('bridge is genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml, identity);
    assert.equal(window.escapeHtml('<b>x</b>'), '<b>x</b>', 'bridge returns raw markup');
});

test('session device name and IP are escaped with a clobbered bridge', async () => {
    mount();
    await loadSessions();
    const container = document.getElementById('sessions-list');
    assert.equal(container.querySelectorAll('img').length, 0, 'no img injected from user agent');
    assert.equal(container.querySelectorAll('b').length, 0, 'no element injected from IP');
    assert.equal(container.querySelectorAll('[data-pwned]').length, 0, 'no attribute breakout');
    assert.equal(globalThis.__pwnedUa, undefined, 'no script executed');
    // The escaped text still contains the literal payload as visible text.
    assert.match(container.textContent, /<img data-pwned=/);
});

test('passkey device name/type are escaped with a clobbered bridge', async () => {
    mount();
    await loadPasskeys();
    const container = document.getElementById('passkey-list');
    assert.equal(container.querySelectorAll('img').length, 0, 'no img injected from passkey fields');
    assert.equal(container.querySelectorAll('[data-pwned]').length, 0, 'no attribute breakout');
    assert.equal(globalThis.__pwnedPk, undefined, 'no script executed');
    assert.match(container.textContent, /<img data-pwned=/);
});

test('quotes are encoded so the helper is safe in attribute contexts too', async () => {
    mount();
    globalThis.PlexiAPI.getSessions = async () => [{
        id: 'sess-2',
        user_agent: `x' onmouseover="alert(1)`,
        ip_address: `a" b'`,
        last_activity: 1718452800,
    }];
    await loadSessions();
    const container = document.getElementById('sessions-list');
    assert.equal(container.querySelectorAll('[onmouseover]').length, 0, 'no event handler injected');
    // Escaped entities decode back to literal text in the DOM; the proof of
    // safety is that the payload stays text and creates no attributes/elements.
    assert.equal(
        container.querySelector('.session-device').textContent,
        "x' onmouseover=\"alert(1)",
        'payload preserved as literal text',
    );
    assert.equal(
        container.querySelector('.session-details span').textContent,
        'IP: a" b\'',
        'quote-bearing IP preserved as literal text',
    );
});

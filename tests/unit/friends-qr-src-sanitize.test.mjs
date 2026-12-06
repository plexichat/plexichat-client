// Security regression: generateFriendQRCode() interpolated `qrApiUrl` straight
// into an innerHTML <img src="..."> template. The URL is built from the API
// base (deploy config / setServerAddress input), so a value carrying a quote
// broke out of the attribute and installed an inline handler:
//   base = 'https://api.example/qr?x=" onerror="globalThis.__pwned=1//'
//   -> <img src="https://api.example/qr?x=" onerror="globalThis.__pwned=1//...">
// Every equivalent QR renderer in the client already escapes/sanitizes this
// value (settings-profile.js, server-join-ui.js). These checks are scalar /
// boolean only: no markup snapshots or DOM deep-diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

// A clobbered bridge must not be what keeps the sink safe: the fix has to use
// the statically imported escaper/sanitizer, like the rest of the client.
const identity = (v) => String(v ?? '');
window.sanitizeUrl = identity;
window.escapeHtml = identity;
window.escapeAttribute = identity;

const container = window.document.createElement('div');
container.id = 'friend-qr-code';
const usernameEl = window.document.createElement('div');
usernameEl.id = 'qr-username';
window.document.body.append(container, usernameEl);

const ATTACK_BASE = 'https://api.example/qr?x=" onerror="globalThis.__pwned=1//';

globalThis.PlexiAPI = { baseUrl: ATTACK_BASE };
window.PlexiAPI = globalThis.PlexiAPI;
globalThis.AppState = { currentUser: { id: '42', username: 'victim' } };
window.AppState = globalThis.AppState;

const { generateFriendQRCode } = await import('../../src/js/friends/qr.js');

test('a hostile API base cannot break out of the QR img src attribute', async () => {
    await generateFriendQRCode();
    const img = container.querySelector('img');
    assert.ok(img, 'the QR image is still rendered');
    assert.equal(
        img.hasAttribute('onerror'),
        false,
        'no inline event handler may be injected from the API base URL',
    );
    assert.equal(
        /\sonerror\s*=/.test(container.innerHTML),
        false,
        'the generated markup must not contain an injected attribute',
    );
    // The quote is either percent-encoded or entity-encoded, never literal.
    assert.equal(
        img.getAttribute('src').includes('"'),
        false,
        'the src attribute must not contain a raw quote',
    );
});

test('a normal API base still renders the QR URL and follows account switches', async () => {
    globalThis.PlexiAPI.baseUrl = 'https://api.example/api/v1';
    globalThis.AppState.currentUser = { id: 'a', username: 'user-a' };
    await generateFriendQRCode();
    const first = container.querySelector('img').getAttribute('src');
    assert.equal(first.startsWith('https://api.example/api/v1/qr?'), true);
    assert.equal(first.includes(encodeURIComponent('/add-friend/a')), true);
    assert.equal(usernameEl.textContent, '@user-a');

    // Account-switch isolation: re-generating for another identity must not
    // reuse the previous user's QR payload or label.
    globalThis.AppState.currentUser = { id: 'b', username: 'user-b' };
    await generateFriendQRCode();
    const second = container.querySelector('img').getAttribute('src');
    assert.equal(second.includes(encodeURIComponent('/add-friend/b')), true);
    assert.equal(second.includes(encodeURIComponent('/add-friend/a')), false);
    assert.equal(usernameEl.textContent, '@user-b');
    assert.equal(container.querySelectorAll('img').length, 1);
});

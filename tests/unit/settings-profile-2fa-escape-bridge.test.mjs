// Regression: the legacy 2FA settings module rendered the server-supplied
// `backup_codes` with a guard on the *global* escape bridge:
//
//   typeof settingsEscapeHtml === 'function' ? settingsEscapeHtml(code) : code
//
// settings/utils.js publishes that bridge as a plain writable global, so a
// page script / DOM clobbering could replace it with an identity function (or
// it may simply be absent on a page that does not load the bridge). Either way
// a poisoned enable-2FA response put raw markup into the backup-codes list.
// The QR image used the equally clobberable window.sanitizeUrl bridge.
// Both now use statically imported helpers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Deliberately clobber the legacy bridges with identity functions: the exact
// condition the module used to fall back to raw interpolation under.
window.settingsEscapeHtml = (v) => v;
window.sanitizeUrl = (v) => v;
globalThis.settingsEscapeHtml = window.settingsEscapeHtml;
globalThis.sanitizeUrl = window.sanitizeUrl;
window.showToast = () => {};

function resetDom() {
    document.body.innerHTML = `
        <div id="2fa-actions"></div>
        <div id="2fa-setup-container" class="hidden">
            <div class="qr-wrap"><div id="2fa-qr-code"><span>placeholder</span></div></div>
            <div id="2fa-secret"></div>
            <div id="backup-codes-section" class="hidden"><div id="backup-codes-list"></div></div>
        </div>
    `;
}
resetDom();

const { doEnable2FA } = await import(
    '../../src/js/modules/settings/settings-profile.js'
);

function stubApi(result) {
    globalThis.PlexiAPI = {
        baseUrl: 'https://api.example.com/api/v1',
        enable2FA: async () => result,
    };
    window.PlexiAPI = globalThis.PlexiAPI;
}

test('poisoned backup codes are escaped even when the bridge is clobbered', async () => {
    resetDom();
    stubApi({
        qr_uri: 'otpauth://totp/x',
        secret: 'JBSWY3DPEHPK3PXP',
        backup_codes: ['<img src=x onerror="window.__pwned=1">', '&"><script>alert(1)</script>'],
    });

    await doEnable2FA('password');

    const list = document.getElementById('backup-codes-list');
    assert.equal(list.querySelectorAll('img').length, 0, 'no img element injected');
    assert.equal(list.querySelectorAll('script').length, 0, 'no script element injected');
    assert.equal(window.__pwned, undefined, 'the injected handler did not run');
    assert.match(list.textContent, /<img src=x/, 'the code is shown as literal text');
    assert.ok(list.innerHTML.includes('&lt;img'), 'the markup is entity-encoded in the DOM');
});

test('a poisoned QR uri cannot break out of the img src attribute', async () => {
    resetDom();
    stubApi({ qr_uri: 'x" onerror="window.__qrPwned=1', backup_codes: [] });

    await doEnable2FA('password');

    const img = document.querySelector('.qr-wrap img');
    assert.ok(img, 'the QR image is still rendered');
    assert.equal(img.getAttribute('onerror'), null, 'no attribute breakout');
    assert.equal(window.__qrPwned, undefined);
});

/**
 * Regression: PlexiAPI.request rejects on a network/fetch failure (it only
 * resolves with `{error}` for HTTP responses). doEnable2FA() awaited
 * PlexiAPI.enable2FA() with no catch, so a dropped connection rejected the
 * promise with no inline error, no live-region announcement and no toast —
 * the user could not tell the enable request never reached the server.
 *
 * Assertions are scalar / boolean only: no happy-dom deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };
win.renderInlineLoading = (text) => `<span>${text}</span>`;
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { doEnable2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

const ENABLE_RESULT = {
    qr_uri: 'otpauth://totp/PlexiChat:user?secret=JBSWY3DPEHPK3PXP',
    secret: 'JBSWY3DPEHPK3PXP',
    backup_codes: ['ABCD-1234'],
};

function mount() {
    // Other UI test files create their own happy-dom Window at module load;
    // re-bind globals at point of use so this file stays independent of order.
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.AppState = win.AppState;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    document.body.innerHTML = `
        <div id="2fa-status"></div>
        <button id="setup-2fa-btn"></button>
        <div id="2fa-actions"></div>
        <div id="2fa-setup-container" class="hidden">
            <div class="qr-container"><img id="2fa-qr-code" alt="2FA QR Code" /></div>
            <code id="2fa-secret"></code>
            <div id="backup-codes-section" class="hidden">
                <div id="backup-codes-list"></div>
            </div>
            <input id="2fa-confirm-code" />
            <div class="error-message" id="2fa-error"></div>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <input id="disable-2fa-password" />
            <input id="disable-2fa-code" />
            <div class="error-message" id="disable-2fa-error"></div>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://plexichat.example';
    toasts.length = 0;
}

test('a thrown network error while enabling 2FA surfaces visible feedback', async () => {
    mount();
    // Network rejection: request() throws rather than resolving to {error}.
    PlexiAPI.enable2FA = async () => { throw new Error('fetch failed'); };

    await doEnable2FA('password');

    const inline = document.getElementById('2fa-error').textContent || '';
    const region = document.getElementById('twofa-live-region');
    assert.equal(inline.indexOf('fetch failed') !== -1, true,
        'the inline error names the network failure');
    assert.ok(region, 'a live region exists');
    assert.equal(region.textContent.indexOf('fetch failed') !== -1, true,
        'the failure is announced to assistive tech');
    assert.equal(toasts.length, 1, 'an error toast is shown');
    assert.equal(toasts[0].type, 'error', 'the toast is an error toast');
    assert.equal(toasts[0].message.indexOf('fetch failed') !== -1, true,
        'the toast carries the network failure detail');
});

test('a re-enable after the network failure still renders fresh credentials', async () => {
    mount();
    let attempts = 0;
    PlexiAPI.enable2FA = async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('fetch failed');
        return { ...ENABLE_RESULT };
    };

    await doEnable2FA('password');
    await doEnable2FA('password');

    assert.equal(attempts, 2, 'the user can retry the enable request');
    assert.equal(document.getElementById('2fa-secret').textContent, ENABLE_RESULT.secret,
        'the retry renders a fresh secret');
    assert.equal(document.getElementById('2fa-qr-code').getAttribute('src').indexOf('/qr?') !== -1, true,
        'the retry renders a fresh QR image');
    assert.equal(document.getElementById('2fa-actions').classList.contains('hidden'), true,
        'the retry opens the setup panel');
});

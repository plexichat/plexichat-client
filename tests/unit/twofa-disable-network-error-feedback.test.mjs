/**
 * Regression: PlexiAPI.request rejects on a network/fetch failure (it only
 * resolves with `{error}` for HTTP responses). handleDisable2FA() awaited
 * PlexiAPI.disable2FA() with no catch, so a dropped connection left the disable
 * panel open, the inline error empty and the live region silent — the user
 * could not tell the disable request never reached the server.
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

const { handleDisable2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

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
            <img id="2fa-qr-code" alt="2FA QR Code" />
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

test('a thrown network error while disabling 2FA surfaces visible feedback', async () => {
    mount();
    // Network rejection: request() throws rather than resolving to {error}.
    PlexiAPI.disable2FA = async () => { throw new Error('fetch failed'); };
    document.getElementById('disable-2fa-password').value = 'secret';
    document.getElementById('disable-2fa-code').value = '123456';

    await handleDisable2FA({ preventDefault() {} });

    const inline = document.getElementById('disable-2fa-error').textContent || '';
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

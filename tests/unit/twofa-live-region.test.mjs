/**
 * A11y regression: 2FA disable/confirm failures were written into
 * #disable-2fa-error / #2fa-error with textContent only. Those elements carry
 * no aria-live and no role=alert/status, and the error branches make no toast
 * call, so assistive tech never learns that an async 2FA action failed.
 *
 * The failure copy now mirrors into one persistent, visually-hidden assertive
 * live region (with dedupe and a same-tab account-switch seam). Auth failures
 * must interrupt like the sibling field-error announcements (role=alert /
 * aria-live=assertive), not queue politely behind routine status chatter.
 * Assertions are scalar / boolean only: no deep-diffing of happy-dom nodes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const REGION_ID = 'twofa-live-region';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });
win.renderInlineLoading = (text) => `<span>${text}</span>`;
globalThis.renderMenuLoading = () => '';
win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleDisable2FA, handleConfirm2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

function mount() {
    // Several UI test files create their own happy-dom Window at module load;
    // the last one wins, so re-bind the globals at point of use for each test.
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
            <input id="disable-2fa-password" value="wrong" />
            <input id="disable-2fa-code" value="000000" />
            <div class="error-message" id="disable-2fa-error"></div>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://plexichat.example';
    toasts.length = 0;
}

function liveRegion() {
    return document.getElementById(REGION_ID);
}

test('a failed 2FA disable is mirrored into a persistent assertive live region', async () => {
    mount();
    PlexiAPI.disable2FA = async () => ({
        error: { code: 401, message: 'Server rejected the request' },
    });

    await handleDisable2FA({ preventDefault() {} });

    const region = liveRegion();
    assert.ok(region, 'a live region exists');
    assert.equal(region.getAttribute('role'), 'alert');
    assert.equal(region.getAttribute('aria-live'), 'assertive');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden');
    assert.equal(region.textContent.indexOf('Invalid password or 2FA code') !== -1, true,
        'the localizable failure copy is announced');
    assert.equal(document.querySelectorAll(`#${REGION_ID}`).length, 1, 'a single persistent region');

    // No success toast on the error path: the region is the only announcement.
    assert.equal(toasts.length, 0, 'no toast masked the silent failure');
    assert.equal(document.getElementById('disable-2fa-error').textContent.indexOf('Invalid password or 2FA code') !== -1, true,
        'the visible error copy is unchanged');
});

test('a failed 2FA confirm is announced through the same region', async () => {
    mount();
    PlexiAPI.confirm2FA = async () => ({
        error: { code: 401, message: 'Server rejected the code' },
    });

    document.getElementById('2fa-confirm-code').value = '123456';
    await handleConfirm2FA({ preventDefault() {} });

    const region = liveRegion();
    assert.ok(region, 'the persistent region is reused');
    assert.equal(region.textContent.indexOf('Invalid code. Make sure you entered the code from your authenticator app.') !== -1, true,
        'the confirm failure copy is announced');
});

test('identical copy is deduped and an account switch clears the region', async () => {
    mount();
    // Loaded here so the first two tests fail on the missing announcement
    // itself (not on a missing module) when run against the unfixed tree.
    const { announceTwoFAStatus } = await import(
        '../../src/js/settings/security/twofa-live-status.js'
    );
    win.syncTwoFALiveOwner('user-a');
    const copy = 'Please enter a 6-digit code from your authenticator app';
    assert.equal(announceTwoFAStatus(copy), true);
    const first = liveRegion().textContent;

    announceTwoFAStatus(copy);
    assert.equal(liveRegion().textContent, first, 'repeat copy is not re-announced');

    announceTwoFAStatus('A different failure');
    assert.equal(liveRegion().textContent.indexOf('A different failure') !== -1, true,
        'new copy replaces the old copy');

    win.syncTwoFALiveOwner('user-b');
    assert.equal(liveRegion().textContent === '', true,
        'a previous account\'s outcome is cleared on switch');
});

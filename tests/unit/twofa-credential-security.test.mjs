import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// twofa.js touches `window` / `document` at import time, so install a DOM first.
const win = new Window({ url: 'https://localhost/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });
win.renderInlineLoading = (text) => `<span>${text}</span>`;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;
const { doEnable2FA, handleCancel2FA, handleDisable2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

// The QR URL embeds the TOTP secret in its `data` parameter, and the secret and
// backup codes are printed into the page. All three are one-time credentials
// that must not survive the end of the setup flow in the DOM.
const ENABLE_RESULT = {
    qr_uri: 'otpauth://totp/PlexiChat:user?secret=JBSWY3DPEHPK3PXP',
    secret: 'JBSWY3DPEHPK3PXP',
    backup_codes: ['ABCD-1234', '<img src=x onerror=alert(1)>'],
};

function mountSetup() {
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
            <div id="2fa-error"></div>
        </div>
        <div id="2fa-disable-container" class="hidden">
            <input id="disable-2fa-password" />
            <input id="disable-2fa-code" />
            <div id="disable-2fa-error"></div>
        </div>
    `;
    PlexiAPI.baseUrl = 'https://api.example.test';
    return {
        qr: document.getElementById('2fa-qr-code'),
        secret: document.getElementById('2fa-secret'),
        backupSection: document.getElementById('backup-codes-section'),
        backupList: document.getElementById('backup-codes-list'),
    };
}

async function renderCredentials(dom) {
    PlexiAPI.enable2FA = async () => ({ ...ENABLE_RESULT });
    await doEnable2FA('password');

    assert.equal(dom.secret.textContent, ENABLE_RESULT.secret);
    assert.match(dom.qr.getAttribute('src'), /\/qr\?/);
    assert.equal(dom.backupList.querySelectorAll('code').length, 2);
    assert.ok(!dom.backupSection.classList.contains('hidden'));
}

function assertCredentialsCleared(dom) {
    assert.equal(dom.secret.textContent, '', 'the TOTP secret is wiped');
    assert.equal(dom.qr.hasAttribute('src'), false, 'the secret-bearing QR URL is wiped');
    assert.equal(dom.qr.classList.contains('settings-qr-image'), false);
    assert.equal(dom.backupList.querySelectorAll('code').length, 0, 'backup codes are wiped');
    assert.ok(dom.backupSection.classList.contains('hidden'), 'the backup section is hidden');
}

test('cancelling 2FA setup wipes the secret, QR URL and backup codes from the DOM', async () => {
    const dom = mountSetup();
    await renderCredentials(dom);

    handleCancel2FA();

    assertCredentialsCleared(dom);
});

test('disabling 2FA wipes credentials left behind by the setup flow', async () => {
    const dom = mountSetup();
    await renderCredentials(dom);

    PlexiAPI.disable2FA = async () => ({ success: true });
    PlexiAPI.get2FAStatus = async () => ({ enabled: false });
    document.getElementById('disable-2fa-password').value = 'password';
    document.getElementById('disable-2fa-code').value = '123456';
    await handleDisable2FA({ preventDefault() {} });

    assertCredentialsCleared(dom);
});

test('a second enable renders fresh credentials instead of throwing on a missing QR node', async () => {
    const dom = mountSetup();
    await renderCredentials(dom);

    // The old implementation replaced the <img> with one that had no id, so
    // the next doEnable2FA threw on getElementById('2fa-qr-code').parentElement.
    await assert.doesNotReject(() => doEnable2FA('password'));
    assert.match(dom.qr.getAttribute('src'), /\/qr\?/);
});

test('the QR sink ignores a hostile window.sanitizeUrl and injects no markup', async () => {
    const dom = mountSetup();

    // A mutable global is not a security boundary: overwrite it with a value
    // that would be an attribute-breakout XSS if the module still used it.
    win.sanitizeUrl = () => 'javascript:alert(1)" onerror="alert(document.cookie)';
    PlexiAPI.baseUrl = 'javascript:alert(1)//';
    PlexiAPI.enable2FA = async () => ({
        qr_uri: 'otpauth://totp/PlexiChat:user?secret=ABC',
        secret: 'ABC',
        backup_codes: [],
    });

    await doEnable2FA('password');

    // The module's own canonical sanitizer rejects the non-HTTP(S) base URL.
    assert.equal(dom.qr.getAttribute('src'), 'about:blank');
    assert.equal(dom.qr.getAttribute('onerror'), null, 'no injected event handler');
    assert.equal(dom.qr.parentElement.querySelector('script'), null);
    assert.doesNotMatch(dom.qr.parentElement.innerHTML, /onerror|javascript:/);
});

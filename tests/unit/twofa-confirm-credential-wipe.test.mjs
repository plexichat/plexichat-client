// Regression: handleConfirm2FA used to hide the setup panel on success but
// leave the one-time TOTP secret, the secret-bearing QR URL and the backup
// codes in the DOM. Hiding is not deletion: those are still live credentials
// that a later DOM bug, an extension, or a screenshot of the hidden panel can
// harvest. clear2FASetupCredentials() is already called on cancel and disable;
// it must also run once setup is confirmed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The settings modules use Vite-style extensionless relative imports.
register(new URL('./extensionless-imports.mjs', import.meta.url));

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
const { doEnable2FA, handleConfirm2FA } = await import(
    '../../src/js/settings/security/twofa.js'
);

const ENABLE_RESULT = {
    qr_uri: 'otpauth://totp/PlexiChat:user?secret=JBSWY3DPEHPK3PXP',
    secret: 'JBSWY3DPEHPK3PXP',
    backup_codes: ['ABCD-1234', 'WXYZ-5678'],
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
        setupContainer: document.getElementById('2fa-setup-container'),
        confirmInput: document.getElementById('2fa-confirm-code'),
    };
}

test('confirming 2FA setup wipes the secret, QR URL and backup codes from the DOM', async () => {
    const dom = mountSetup();

    PlexiAPI.enable2FA = async () => ({ ...ENABLE_RESULT });
    await doEnable2FA('password');

    // Sanity: the credentials are live before confirmation.
    assert.equal(dom.secret.textContent, ENABLE_RESULT.secret);
    assert.match(dom.qr.getAttribute('src'), /\/qr\?/);
    assert.equal(dom.backupList.querySelectorAll('code').length, 2);
    assert.ok(!dom.backupSection.classList.contains('hidden'));

    PlexiAPI.confirm2FA = async () => ({ success: true });
    PlexiAPI.get2FAStatus = async () => ({ enabled: true });
    dom.confirmInput.value = '123456';
    await handleConfirm2FA({ preventDefault() {} });

    // The panel is hidden, but hiding alone is not enough: no valid credential
    // may survive in the document after setup completes.
    assert.ok(dom.setupContainer.classList.contains('hidden'));
    assert.equal(dom.secret.textContent, '', 'TOTP secret wiped');
    assert.equal(dom.qr.hasAttribute('src'), false, 'secret-bearing QR URL wiped');
    assert.equal(dom.qr.classList.contains('settings-qr-image'), false);
    assert.equal(dom.backupList.querySelectorAll('code').length, 0, 'backup codes wiped');
    assert.ok(dom.backupSection.classList.contains('hidden'), 'backup section hidden');
    assert.equal(dom.confirmInput.value, '');
});

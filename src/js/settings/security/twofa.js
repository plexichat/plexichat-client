/**
 * Settings Module - Security 2FA
 * @module settings/security/twofa
 */

import { currentUser } from '../state.js';
import { showToast, renderInlineLoading, sanitizeUrl, settingsEscapeHtml } from '../utils.js';
import { PlexiAPI } from '../../api.js';

/**
 * Loads the 2FA status
 * @async
 * @function
 * @export
 * @name load2FAStatus
 */
export async function load2FAStatus() {
    const status2fa = document.getElementById('2fa-status');
    const setupBtn = document.getElementById('setup-2fa-btn');

    if (status2fa) status2fa.innerHTML = renderInlineLoading('Loading 2FA status...');
    const result = await PlexiAPI.get2FAStatus();

    if (result.error) {
        if (status2fa) {
            status2fa.textContent = 'Unable to load 2FA status.';
            status2fa.className = '';
        }
        return;
    }

    const isEnabled = result.enabled || currentUser?.totp_enabled;

    if (isEnabled) {
        if (status2fa) {
            status2fa.textContent = 'Two-factor authentication is enabled. Your account is more secure.';
            status2fa.className = 'status-enabled';
        }
        if (setupBtn) {
            setupBtn.textContent = 'Disable 2FA';
            setupBtn.className = 'btn btn-danger';
            setupBtn.onclick = showDisable2FA;
        }
    } else {
        if (status2fa) {
            status2fa.textContent = 'Two-factor authentication is not enabled. Enable it for extra security.';
            status2fa.className = 'status-disabled';
        }
        if (setupBtn) {
            setupBtn.textContent = 'Enable 2FA';
            setupBtn.className = 'btn btn-secondary';
            setupBtn.onclick = startEnable2FA;
        }
    }
}

/**
 * Starts the 2FA enable process
 * @async
 * @function
 * @export
 * @name startEnable2FA
 */
export async function startEnable2FA() {
    showEditModal('2fa-password');
}

/**
 * Completes the 2FA enable process
 * @param {string} password - User's password
 * @async
 * @function
 * @export
 * @name doEnable2FA
 */
export async function doEnable2FA(password) {
    if (!password) return;

    const result = await PlexiAPI.enable2FA(password);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password';
        else if (result.error.code === 409) errorMsg = '2FA is already enabled';
        showToast(errorMsg, 'error');
        return;
    }

    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-setup-container').classList.remove('hidden');

    const qrImg = document.getElementById('2fa-qr-code');
    if (result.qr_uri) {
        const qrContainer = qrImg.parentElement;
        if (qrContainer) {
            const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=200x200&data=${encodeURIComponent(result.qr_uri)}`;
            qrContainer.innerHTML = `
                <img src="${sanitizeUrl(qrApiUrl)}" alt="2FA QR Code" class="settings-qr-image">
            `;
        }
    }

    if (result.secret) {
        document.getElementById('2fa-secret').textContent = result.secret;
    }

    if (result.backup_codes && result.backup_codes.length > 0) {
        const backupSection = document.getElementById('backup-codes-section');
        const backupList = document.getElementById('backup-codes-list');
        backupSection.classList.remove('hidden');
        backupList.innerHTML = result.backup_codes.map(code => `<code>${settingsEscapeHtml(code)}</code>`).join('');
    }
}

/**
 * Shows the disable 2FA form
 * @function
 * @export
 * @name showDisable2FA
 */
export function showDisable2FA() {
    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-disable-container').classList.remove('hidden');
}

/**
 * Hides the disable 2FA form
 * @function
 * @export
 * @name cancelDisable2FA
 */
export function cancelDisable2FA() {
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('disable-2fa-password').value = '';
    document.getElementById('disable-2fa-code').value = '';
    document.getElementById('disable-2fa-error').textContent = '';
}

/**
 * Handles the disable 2FA form submission
 * @async
 * @function
 * @export
 * @name handleDisable2FA
 */
export async function handleDisable2FA(e) {
    e.preventDefault();
    const password = document.getElementById('disable-2fa-password').value;
    const code = document.getElementById('disable-2fa-code').value.trim();
    const error = document.getElementById('disable-2fa-error');

    if (!password) {
        error.textContent = 'Password is required';
        return;
    }

    if (!code) {
        error.textContent = '2FA code is required';
        return;
    }

    const result = await PlexiAPI.disable2FA(password, code);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password or 2FA code';
        else if (result.error.code === 400) errorMsg = 'Invalid request';
        error.textContent = errorMsg;
        return;
    }

    showToast('Two-factor authentication disabled.', 'success');
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('disable-2fa-password').value = '';
    document.getElementById('disable-2fa-code').value = '';
    error.textContent = '';

    if (currentUser) currentUser.totp_enabled = false;
    await load2FAStatus();
}

/**
 * Handles the confirm 2FA form submission
 * @async
 * @function
 * @export
 * @name handleConfirm2FA
 */
export async function handleConfirm2FA(e) {
    e.preventDefault();
    const code = document.getElementById('2fa-confirm-code').value.trim();
    const error = document.getElementById('2fa-error');

    if (!code || code.length !== 6) {
        error.textContent = 'Please enter a 6-digit code from your authenticator app';
        return;
    }

    const result = await PlexiAPI.confirm2FA(code);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid code. Make sure you entered the code from your authenticator app.';
        else if (result.error.code === 400) errorMsg = 'Invalid code format';
        error.textContent = errorMsg;
        return;
    }

    showToast('Two-factor authentication enabled successfully!', 'success');
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    error.textContent = '';

    if (currentUser) currentUser.totp_enabled = true;
    await load2FAStatus();
}

/**
 * Handles the cancel 2FA setup button
 * @function
 * @export
 * @name handleCancel2FA
 */
export function handleCancel2FA() {
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    document.getElementById('2fa-error').textContent = '';
}

/**
 * Sets up 2FA event listeners
 * @function
 * @export
 * @name setup2FAListeners
 */
export function setup2FAListeners() {
    document.getElementById('confirm-2fa-form')?.addEventListener('submit', handleConfirm2FA);
    document.getElementById('disable-2fa-form')?.addEventListener('submit', handleDisable2FA);
    document.getElementById('cancel-2fa-btn')?.addEventListener('click', handleCancel2FA);
    document.getElementById('cancel-disable-2fa-btn')?.addEventListener('click', cancelDisable2FA);
}
/**
 * Settings Module - Security 2FA
 * @module settings/security/twofa
 */

import { currentUser } from '../state.js';
import { settingsEscapeHtml, sanitizeUrl } from '../utils.js';
import { PlexiAPI } from '../../api.js';
import {
    announceTwoFAStatus,
    clearTwoFAStatus,
    syncTwoFALiveOwner,
} from './twofa-live-status.js';

/**
 * Remove every one-time credential the setup flow renders into the DOM.
 *
 * The QR image encodes the TOTP secret in its `/qr?...&data=` URL, and the
 * secret and backup codes are printed as text. Once setup is cancelled or 2FA
 * is disabled those values are live secrets that no longer belong in the
 * document: a later DOM-scripting bug, a browser extension, or a screenshot of
 * a still-hidden panel could otherwise harvest them. This helper is called on
 * cancel, after a successful disable, and before rendering a fresh setup so a
 * previous attempt's credentials are never left behind.
 *
 * @function
 * @name clear2FASetupCredentials
 */
function clear2FASetupCredentials() {
    const qrImg = document.getElementById('2fa-qr-code');
    if (qrImg) {
        // Clear the src as well as the class: the URL itself is the
        // secret-bearing value, so it must not linger as an attribute.
        qrImg.removeAttribute('src');
        qrImg.classList.remove('settings-qr-image');
    }

    const secret = document.getElementById('2fa-secret');
    if (secret) secret.textContent = '';

    const backupSection = document.getElementById('backup-codes-section');
    if (backupSection) backupSection.classList.add('hidden');

    const backupList = document.getElementById('backup-codes-list');
    if (backupList) backupList.replaceChildren();
}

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

    if (status2fa) status2fa.innerHTML = window.renderInlineLoading('Loading 2FA status...');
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

    // Drop credentials from any earlier attempt before rendering new ones.
    clear2FASetupCredentials();

    let result;
    try {
        result = await PlexiAPI.enable2FA(password);
    } catch (err) {
        // PlexiAPI.request rejects on a network/fetch failure; it only resolves
        // with `{error}` for HTTP responses. Without this catch the setup
        // panel stays open with no message at all, so the user cannot tell the
        // enable request never reached the server. Mirror the failure into the
        // visible error, the polite live region and an error toast.
        const message = 'Failed to enable 2FA: ' + (err?.message || 'network error');
        const error = document.getElementById('2fa-error');
        if (error) error.textContent = message;
        announceTwoFAStatus(message);
        window.showToast(message, 'error');
        return;
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password';
        else if (result.error.code === 409) errorMsg = '2FA is already enabled';
        window.showToast(errorMsg, 'error');
        return;
    }

    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-setup-container').classList.remove('hidden');

    const qrImg = document.getElementById('2fa-qr-code');
    if (result.qr_uri && qrImg) {
        const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=200x200&data=${encodeURIComponent(result.qr_uri)}`;
        // Build the attribute through the DOM instead of interpolating into an
        // innerHTML string, and use the module's own canonical sanitizer rather
        // than the mutable `window.sanitizeUrl` global. The old string build
        // also replaced the <img> with one that had no id, so a second enable
        // threw on `getElementById(...).parentElement`. Keeping the same node
        // here fixes both the unguarded sink and that follow-on failure.
        qrImg.setAttribute('src', sanitizeUrl(qrApiUrl));
        qrImg.classList.add('settings-qr-image');
    }

    const secret = document.getElementById('2fa-secret');
    if (result.secret && secret) {
        secret.textContent = result.secret;
    }

    if (result.backup_codes && result.backup_codes.length > 0) {
        const backupSection = document.getElementById('backup-codes-section');
        const backupList = document.getElementById('backup-codes-list');
        if (backupSection) backupSection.classList.remove('hidden');
        if (backupList) {
            backupList.innerHTML = result.backup_codes.map(code => `<code>${settingsEscapeHtml(code)}</code>`).join('');
        }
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
/**
 * Hand keyboard focus off to the revealed 2FA action after a success hides the
 * panel that held the focused submit button. Disabling the button blurs it in
 * most browsers; hiding the panel then strands focus on an invisible control.
 * The now-visible action in #2fa-actions is the sensible target.
 */
function focusRevealed2FAAction(containerId, focusedBefore) {
    const panel = document.getElementById?.(containerId);
    if (!focusedBefore || !panel || typeof panel.contains !== 'function') return;
    if (!panel.contains(focusedBefore)) return;
    const next = document.getElementById?.('setup-2fa-btn');
    if (next && typeof next.focus === 'function') next.focus();
}

export async function handleDisable2FA(e) {
    e.preventDefault();
    const form = e.target;
    const submitBtn = form?.querySelector?.('button[type="submit"]');
    const focusedBefore = document.activeElement;
    if (submitBtn?.disabled) return;
    const originalLabel = submitBtn?.textContent;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.textContent = 'Disabling…';
    }
    form?.setAttribute?.('aria-busy', 'true');

    try {
        // Observe the 2FA live region's owner at point of use; a same-tab account
    // switch clears a prior account's outcome even when the shared hook is
    // unavailable. Reset any prior copy so a repeated failure is announced.
    syncTwoFALiveOwner();
    clearTwoFAStatus();
    const password = document.getElementById('disable-2fa-password').value;
    const code = document.getElementById('disable-2fa-code').value.trim();
    const error = document.getElementById('disable-2fa-error');

    if (!password) {
        error.textContent = 'Password is required';
        announceTwoFAStatus('Password is required');
        return;
    }

    if (!code) {
        error.textContent = '2FA code is required';
        announceTwoFAStatus('2FA code is required');
        return;
    }

    let result;
    try {
        result = await PlexiAPI.disable2FA(password, code);
    } catch (err) {
        // PlexiAPI.request rejects on a network/fetch failure; it only resolves
        // with `{error}` for HTTP responses. Without this catch the disable
        // panel stays open with no message at all, so the user cannot tell the
        // request never reached the server. Mirror the failure into the visible
        // error, the polite live region and an error toast.
        const message = 'Failed to disable 2FA: ' + (err?.message || 'network error');
        error.textContent = message;
        announceTwoFAStatus(message);
        window.showToast(message, 'error');
        return;
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password or 2FA code';
        else if (result.error.code === 400) errorMsg = 'Invalid request';
        error.textContent = errorMsg;
        // The visible error element has no live region; mirror the same
        // localizable copy into the persistent polite region so assistive tech
        // learns the async disable failed.
        announceTwoFAStatus(errorMsg);
        return;
    }

    // The QR, secret, and backup codes from the setup that just got disabled
    // are no longer valid credentials and must not remain in the DOM.
    clear2FASetupCredentials();

    window.showToast('Two-factor authentication disabled.', 'success');
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('disable-2fa-password').value = '';
    document.getElementById('disable-2fa-code').value = '';
    error.textContent = '';
    clearTwoFAStatus();

        if (currentUser) currentUser.totp_enabled = false;
        await load2FAStatus();
        focusRevealed2FAAction('2fa-disable-container', focusedBefore);
    } finally {
        form?.removeAttribute?.('aria-busy');
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            if (originalLabel !== undefined) submitBtn.textContent = originalLabel;
        }
    }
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
    const form = e.target;
    const submitBtn = form?.querySelector?.('button[type="submit"]');
    const focusedBefore = document.activeElement;
    if (submitBtn?.disabled) return;
    const originalLabel = submitBtn?.textContent;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.textContent = 'Verifying…';
    }
    form?.setAttribute?.('aria-busy', 'true');

    try {
        // Same owner reset as the disable handler: no stale cross-account copy.
    syncTwoFALiveOwner();
    clearTwoFAStatus();
    const code = document.getElementById('2fa-confirm-code').value.trim();
    const error = document.getElementById('2fa-error');

    if (!code || code.length !== 6) {
        const message = 'Please enter a 6-digit code from your authenticator app';
        error.textContent = message;
        announceTwoFAStatus(message);
        return;
    }

    let result;
    try {
        result = await PlexiAPI.confirm2FA(code);
    } catch (err) {
        // PlexiAPI.request rejects on a network/fetch failure; it only resolves
        // with `{error}` for HTTP responses. Without this catch the setup panel
        // stays open with no message at all, so the user cannot tell the
        // confirmation never reached the server. Mirror the failure into the
        // visible error, the polite live region and an error toast.
        const message = 'Failed to confirm 2FA: ' + (err?.message || 'network error');
        error.textContent = message;
        announceTwoFAStatus(message);
        window.showToast(message, 'error');
        return;
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid code. Make sure you entered the code from your authenticator app.';
        else if (result.error.code === 400) errorMsg = 'Invalid code format';
        error.textContent = errorMsg;
        announceTwoFAStatus(errorMsg);
        return;
    }

    window.showToast('Two-factor authentication enabled successfully!', 'success');
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    error.textContent = '';
    clearTwoFAStatus();

    // Setup is complete. Hiding the panel is not enough: the QR URL encodes
    // the TOTP secret and the secret + backup codes are still live, valid
    // credentials sitting in the document. A later DOM bug, an extension, or
    // a screenshot of the still-hidden panel could harvest them, so wipe every
    // copy now (the same way cancel and disable already do).
    clear2FASetupCredentials();

        if (currentUser) currentUser.totp_enabled = true;
        await load2FAStatus();
        focusRevealed2FAAction('2fa-setup-container', focusedBefore);
    } finally {
        form?.removeAttribute?.('aria-busy');
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            if (originalLabel !== undefined) submitBtn.textContent = originalLabel;
        }
    }
}

/**
 * Handles the cancel 2FA setup button
 * @function
 * @export
 * @name handleCancel2FA
 */
export function handleCancel2FA() {
    // Cancelling setup abandons the generated secret; wipe every copy of it
    // from the document before hiding the panel.
    clear2FASetupCredentials();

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

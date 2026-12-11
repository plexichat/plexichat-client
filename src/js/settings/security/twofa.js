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
 * Field-level validation feedback for the two 2FA settings forms.
 *
 * A failed submit used to write only a form-level .error-message node: the
 * offending control was not flagged, had no link to the message, kept focus on
 * the submit button, and stayed marked invalid after the user fixed it. Flag
 * the control, announce the specific message, move focus there, and clear the
 * state as soon as the value is corrected.
 */
const TWOFA_FIELD_ERROR_HANDLER = Symbol('pcxTwofaFieldErrorHandler');

function clearTwoFAFieldError(fieldId, errorId) {
    const field = document.getElementById?.(fieldId);
    const error = document.getElementById?.(errorId);
    if (field && field[TWOFA_FIELD_ERROR_HANDLER]) {
        field.removeEventListener('input', field[TWOFA_FIELD_ERROR_HANDLER]);
        delete field[TWOFA_FIELD_ERROR_HANDLER];
    }
    if (field) {
        field.removeAttribute('aria-invalid');
        const kept = (field.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter((token) => token && token !== errorId);
        if (kept.length) field.setAttribute('aria-describedby', kept.join(' '));
        else field.removeAttribute('aria-describedby');
    }
    if (error) error.textContent = '';
}

function flagTwoFAFieldError(fieldId, errorId, message, { focus = true } = {}) {
    const field = document.getElementById?.(fieldId);
    const error = document.getElementById?.(errorId);
    if (!field || !error) return;
    clearTwoFAFieldError(fieldId, errorId);
    error.textContent = message;
    error.setAttribute('role', 'alert');
    error.setAttribute('aria-live', 'assertive');
    field.setAttribute('aria-invalid', 'true');
    const describedBy = (field.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((token) => token && token !== errorId);
    describedBy.push(errorId);
    field.setAttribute('aria-describedby', describedBy.join(' '));
    if (focus) field.focus();
    const onCorrection = () => clearTwoFAFieldError(fieldId, errorId);
    field[TWOFA_FIELD_ERROR_HANDLER] = onCorrection;
    field.addEventListener('input', onCorrection);
}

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
 * @returns {Promise<{ok: boolean, code?: number, message?: string}>} Outcome for
 *   the password-gate caller: `ok:true` on success; on failure the normalized
 *   server code/message (401 = the gate password itself was rejected).
 * @async
 * @function
 * @export
 * @name doEnable2FA
 */
export async function doEnable2FA(password) {
    if (!password) return { ok: false, code: 400, message: 'Password is required' };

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
        // visible error, the assertive failure region and an error toast.
        const message = 'Failed to enable 2FA: ' + (err?.message || 'network error');
        const error = document.getElementById('2fa-error');
        if (error) error.textContent = message;
        announceTwoFAStatus(message);
        window.showToast(message, 'error');
        return { ok: false, code: 0, message };
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password';
        else if (result.error.code === 409) errorMsg = '2FA is already enabled';
        // Like the disable/confirm server-rejection paths, mirror the copy
        // into the persistent assertive region instead of leaving only a
        // transient toast. The caller (the edit-modal gate) uses the returned
        // code: a 401 is a field-level failure it reopens the password gate
        // for, while 409/500 stay toast + announcement only.
        announceTwoFAStatus(errorMsg || 'Failed to enable 2FA');
        window.showToast(errorMsg, 'error');
        return { ok: false, code: result.error.code, message: errorMsg };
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
    return { ok: true };
}

/**
 * Move focus into a panel that was just revealed, or back to the action that
 * replaced a hidden one. Hiding the focused element's ancestor drops focus to
 * <body> in every browser, so a panel swap without this strands keyboard users
 * at the top of the document.
 * @param {string} elementId
 */
function focusAfter2FAPanelSwap(elementId) {
    const element = document.getElementById?.(elementId);
    if (element && typeof element.focus === 'function') element.focus();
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
    // The button that opened this panel is now hidden with its container.
    // Move focus to the first field of the revealed form instead of letting
    // the browser drop it to <body>.
    focusAfter2FAPanelSwap('disable-2fa-password');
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
    clearTwoFAFieldError('disable-2fa-password', 'disable-2fa-error');
    clearTwoFAFieldError('disable-2fa-code', 'disable-2fa-error');
    // Same swap in reverse: the focused Cancel button is hidden with the form.
    focusAfter2FAPanelSwap('setup-2fa-btn');
}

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

/**
 * Handles the disable 2FA form submission
 * @async
 * @function
 * @export
 * @name handleDisable2FA
 */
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
    clearTwoFAFieldError('disable-2fa-password', 'disable-2fa-error');
    clearTwoFAFieldError('disable-2fa-code', 'disable-2fa-error');
    const password = document.getElementById('disable-2fa-password').value;
    const code = document.getElementById('disable-2fa-code').value.trim();
    const error = document.getElementById('disable-2fa-error');

    if (!password) {
        flagTwoFAFieldError('disable-2fa-password', 'disable-2fa-error', 'Password is required');
        announceTwoFAStatus('Password is required');
        return;
    }

    if (!code) {
        flagTwoFAFieldError('disable-2fa-code', 'disable-2fa-error', '2FA code is required');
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
        // error, the assertive failure region and an error toast.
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
        // A server rejection only wrote to the banner: focus stayed on the
        // re-enabled submit button and neither credential was identified as
        // the one to fix, unlike the empty-field paths above and the confirm
        // form's server-rejection path (WCAG 3.3.1). The disable route's
        // 401s are distinguishable -- "Invalid password" vs "Invalid 2FA
        // code" -- so flag only the named field; a generic 401 that names
        // neither (older servers) flags both, like login's 401, and focus
        // lands on the first. A 400 (required / 2FA not enabled), 429
        // (too many attempts -- a correct credential is not invalid) or
        // 500 stays banner-only rather than marking a field that may be
        // correct.
        if (result.error.code === 401) {
            const serverMessage = String(result.error.message || '');
            const namesPassword = /invalid password/i.test(serverMessage);
            const namesCode = /invalid (?:2fa )?code/i.test(serverMessage);
            if (namesPassword && !namesCode) {
                flagTwoFAFieldError('disable-2fa-password', 'disable-2fa-error', 'Invalid password');
                errorMsg = 'Invalid password';
            } else if (namesCode && !namesPassword) {
                flagTwoFAFieldError('disable-2fa-code', 'disable-2fa-error', 'Invalid 2FA code');
                errorMsg = 'Invalid 2FA code';
            } else {
                flagTwoFAFieldError('disable-2fa-password', 'disable-2fa-error', errorMsg, { focus: false });
                flagTwoFAFieldError('disable-2fa-code', 'disable-2fa-error', errorMsg, { focus: false });
                document.getElementById('disable-2fa-password')?.focus();
            }
        } else {
            error.textContent = errorMsg;
        }
        // The visible error element has no live region; mirror the same
        // localizable copy into the persistent assertive region so assistive tech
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
    clearTwoFAFieldError('disable-2fa-password', 'disable-2fa-error');
    clearTwoFAFieldError('disable-2fa-code', 'disable-2fa-error');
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
    clearTwoFAFieldError('2fa-confirm-code', '2fa-error');
    const code = document.getElementById('2fa-confirm-code').value.trim();

    if (!code || code.length !== 6) {
        const message = 'Please enter a 6-digit code from your authenticator app';
        flagTwoFAFieldError('2fa-confirm-code', '2fa-error', message);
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
        // visible error, the assertive failure region and an error toast.
        const message = 'Failed to confirm 2FA: ' + (err?.message || 'network error');
        flagTwoFAFieldError('2fa-confirm-code', '2fa-error', message);
        announceTwoFAStatus(message);
        window.showToast(message, 'error');
        return;
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid code. Make sure you entered the code from your authenticator app.';
        else if (result.error.code === 400) errorMsg = 'Invalid code format';
        // A server-rejected code is the same failure as the malformed-code
        // check above, just reported asynchronously. Writing only the inline
        // text left #2fa-confirm-code unflagged, unlinked and unfocused while
        // the sibling validation branch used the field-error contract. Route
        // the rejection through the same helper so the control is flagged,
        // linked to the visible message, focused and cleared on correction.
        flagTwoFAFieldError('2fa-confirm-code', '2fa-error', errorMsg);
        announceTwoFAStatus(errorMsg);
        return;
    }

    window.showToast('Two-factor authentication enabled successfully!', 'success');
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    clearTwoFAFieldError('2fa-confirm-code', '2fa-error');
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
    clearTwoFAFieldError('2fa-confirm-code', '2fa-error');
    // The Cancel button that was just used lives in the hidden panel; hand
    // focus to the revealed action rather than dropping it to <body>.
    focusAfter2FAPanelSwap('setup-2fa-btn');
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

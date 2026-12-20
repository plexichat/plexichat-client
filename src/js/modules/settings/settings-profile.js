/**
 * Settings Profile Module
 * Profile edit, nickname, avatar updates, and 2FA management.
 * Extracted from settings.js
 */

// The 2FA setup response is server-controlled. Use the statically imported
// escapers, never the mutable `window.settingsEscapeHtml` /
// `window.sanitizeUrl` bridges published by settings/utils.js: a page script
// (or DOM clobbering) can replace those with identity functions, and the old
// `typeof ... === 'function' ? ... : code` fallback emitted a raw backup code
// into innerHTML whenever the bridge was absent. That is stored XSS via a
// poisoned enable-2FA response.
import { settingsEscapeHtml, sanitizeUrl } from '../../settings/utils.js';
import { clearFieldError, flagFieldError } from '../../app/form-field-errors.js';

// ─── field-level error association ─────────────────────────────────────────────
// The visible validation error lives in #edit-error at the bottom of the form.
// On its own it does not tell a keyboard or screen-reader user which control is
// wrong. Route it through the shared helper so the message is also an assertive
// alert (role=alert, aria-live=assertive): the offending control is flagged with
// aria-invalid, linked via aria-describedby, focused, and cleared on the first
// correction. The visible copy is left untouched. This mirrors the sibling
// settings/profile/edit.js surface.
const EDIT_ERROR_ID = 'edit-error';

function clearEditError(input) {
    clearFieldError(input?.id, EDIT_ERROR_ID);
}

function showEditError(input, message) {
    if (!message) {
        clearEditError(input);
        return;
    }
    flagFieldError(input?.id, EDIT_ERROR_ID, message);
}

let currentUser = null;
let twoFASecret = null;
let twoFABackupCodes = null;

/**
 * Identity of the account that owns this settings form. Captured before an
 * awaited save and compared when it settles: a same-tab account switch reuses
 * this module, so a continuation from the previous account must not write the
 * new account's gateway presence or its persisted status. Returns '' when no
 * identity is known, so anonymous callers still settle normally.
 * @returns {string}
 */
function accountScope() {
    try {
        const state = globalThis.AppState || globalThis.window?.AppState;
        const marker = globalThis.localStorage?.getItem?.('plexichat-active-user-id');
        const id = state?.currentUser?.id ?? currentUser?.id ?? marker;
        return id == null ? '' : String(id);
    } catch {
        return '';
    }
}

async function loadUser() {
    try {
        const result = await PlexiAPI.getMe(false);

        if (result.error) {
            if (result.error.code === 401 || result.error.code === 403) {
                if (typeof handleAuthFailure === 'function') {
                    handleAuthFailure('Settings auth failed: ' + result.error.message);
                }
                return;
            }
            window.showToast('Failed to load user data: ' + (result.error.message || 'Unknown error'), 'error');
            return;
        }

        currentUser = result.user || result;
        updateAccountDisplay();
    } catch {
        window.showToast('Network error loading user data', 'error');
    }
}

function updateAccountDisplay() {
    if (!currentUser) return;

    const usernameEl = document.getElementById('account-username');
    const emailEl = document.getElementById('account-email');
    const idEl = document.getElementById('account-id');

    if (usernameEl) usernameEl.textContent = currentUser.username || 'Unknown';
    if (emailEl) emailEl.textContent = currentUser.email || 'Not set';
    if (idEl) idEl.textContent = currentUser.id || 'Unknown';

    const avatar = document.getElementById('account-avatar');
    if (avatar) {
        if (typeof renderAvatar === 'function') {
            window.renderAvatar(avatar, currentUser);
        } else {
            const color = typeof getAvatarColor === 'function'
                ? getAvatarColor(currentUser.id)
                : '#4ade80';
            avatar.style.background = color;
            avatar.style.backgroundImage = 'none';
        }
    }
}

async function load2FAStatus() {
    const result = await PlexiAPI.get2FAStatus();
    const status2fa = document.getElementById('2fa-status');
    const setupBtn = document.getElementById('setup-2fa-btn');

    if (result.error) {
        if (status2fa) status2fa.textContent = 'Unable to load 2FA status.';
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

async function startEnable2FA() {
    if (typeof showEditModal === 'function') {
        showEditModal('2fa-password');
    }
}

async function doEnable2FA(password) {
    if (!password) return;

    const result = await PlexiAPI.enable2FA(password);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password';
        else if (result.error.code === 409) errorMsg = '2FA is already enabled';
        window.showToast(errorMsg, 'error');
        return;
    }

    document.getElementById('2fa-actions')?.classList.add('hidden');
    document.getElementById('2fa-setup-container')?.classList.remove('hidden');

    if (result.qr_uri) {
        const qrContainer = document.getElementById('2fa-qr-code')?.parentElement;
        if (qrContainer) {
            const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=200x200&data=${encodeURIComponent(result.qr_uri)}`;
            qrContainer.innerHTML = `<img src="${settingsEscapeHtml(sanitizeUrl(qrApiUrl))}" alt="2FA QR Code" class="settings-qr-image">`;
        }
    }

    if (result.secret) {
        const secretEl = document.getElementById('2fa-secret');
        if (secretEl) secretEl.textContent = result.secret;
        twoFASecret = result.secret;
    }

    if (result.backup_codes && result.backup_codes.length > 0) {
        twoFABackupCodes = result.backup_codes;
        const backupSection = document.getElementById('backup-codes-section');
        const backupList = document.getElementById('backup-codes-list');
        if (backupSection) backupSection.classList.remove('hidden');
        if (backupList) {
            backupList.innerHTML = result.backup_codes.map(code =>
                `<code>${settingsEscapeHtml(code)}</code>`
            ).join('');
        }
    }
}

function showDisable2FA() {
    document.getElementById('2fa-actions')?.classList.add('hidden');
    document.getElementById('2fa-disable-container')?.classList.remove('hidden');
}

function copyUserId() {
    if (currentUser?.id) {
        window.copyToClipboard(String(currentUser.id), 'User ID copied!');
    }
}

function showEditModal(field) {
    const modal = document.getElementById('edit-modal');
    const title = document.getElementById('edit-modal-title');
    const label = document.getElementById('edit-label');
    const input = document.getElementById('edit-input');
    const passwordGroup = document.getElementById('password-confirm-group');

    if (!modal || !input) return;

    input.dataset.field = field;
    // WCAG 1.3.5: this single input is reused for several kinds of personal
    // data, so its autocomplete token must follow the field being edited.
    // settings/profile/edit.js drives the same #edit-input and already does
    // this -- keep both paths in sync so no entry point leaves a bare field.
    const autocompleteByField = {
        username: 'username',
        email: 'email',
        password: 'new-password', // pragma: allowlist secret
        '2fa-password': 'current-password', // pragma: allowlist secret
    };
    const autocompleteToken = autocompleteByField[field];
    if (autocompleteToken) input.setAttribute('autocomplete', autocompleteToken);
    // A previous attempt's error must not follow the user into a different
    // field: clear the visible message and both controls' invalid state.
    clearEditError(input);
    clearEditError(document.getElementById('current-password'));

    switch (field) {
        case 'username':
            if (title) title.textContent = 'Change Username';
            if (label) label.textContent = 'New Username';
            input.type = 'text';
            input.value = currentUser?.username || '';
            passwordGroup?.classList.add('hidden');
            break;
        case 'email':
            if (title) title.textContent = 'Change Email';
            if (label) label.textContent = 'New Email';
            input.type = 'email';
            input.value = currentUser?.email || '';
            passwordGroup?.classList.add('hidden');
            break;
        case 'password':
            if (title) title.textContent = 'Change Password';
            if (label) label.textContent = 'New Password';
            input.type = 'password';
            input.value = '';
            passwordGroup?.classList.remove('hidden');
            break;
        case '2fa-password':
            if (title) title.textContent = 'Enable Two-Factor Authentication';
            if (label) label.textContent = 'Enter your password to continue';
            input.type = 'password';
            input.value = '';
            passwordGroup?.classList.add('hidden');
            break;
    }

    modal.classList.remove('hidden');
    input.focus();
}

function showPasswordModal() {
    showEditModal('password');
}

async function handleEditSubmit(e) {
    e.preventDefault();

    const input = document.getElementById('edit-input');
    const field = input?.dataset.field;
    const value = input?.value.trim();

    if (!value) {
        showEditError(input, 'This field is required.');
        return;
    }

    if (field === '2fa-password') {
        document.getElementById('edit-modal')?.classList.add('hidden');
        clearEditError(input);
        doEnable2FA(value);
        return;
    }

    const data = {};
    if (field === 'password') {
        const currentPassword = document.getElementById('current-password')?.value;
        if (!currentPassword) {
            showEditError(document.getElementById('current-password'), 'Current password is required.');
            return;
        }
        data.password = value;
        data.current_password = currentPassword;
    } else {
        data[field] = value;
    }

    let result;
    try {
        result = await PlexiAPI.updateMe(data);
    } catch (err) {
        console.error('Failed to save settings:', err);
        showEditError(input, 'Could not save. Check your connection and try again.');
        return;
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid current password';
        else if (result.error.code === 409) errorMsg = 'Username or email already taken';
        else if (result.error.code === 400) errorMsg = 'Invalid input';
        let invalidInput = field === 'password'
            ? document.getElementById('current-password')
            : input;
        if (result.error.code === 401) invalidInput = document.getElementById('current-password');
        showEditError(invalidInput, errorMsg);
        return;
    }

    document.getElementById('edit-modal')?.classList.add('hidden');
    clearEditError(input);
    clearEditError(document.getElementById('current-password'));
    await loadUser();
    window.showToast('Settings updated!', 'success');
}

async function handleStatusSubmit(e) {
    e.preventDefault();

    const customStatus = document.getElementById('custom-status')?.value.trim();
    const customEmoji = document.getElementById('custom-emoji')?.value.trim();
    const customStatusExpiry = document.getElementById('custom-status-expiry')?.value || null;
    const status = document.getElementById('presence-status')?.value || 'online';
    // Pin the form's owner before the request: the continuation below updates
    // the gateway and the stored preference, both shared by whichever account
    // is signed in when it settles.
    const ownerAccountId = accountScope();

    // A missing input is null ("leave unchanged"); an empty input is ''
    // ("clear"). Collapsing both to null made clearing a custom status a
    // no-op on the server.
    const result = await PlexiAPI.updatePresence(
        status,
        customStatus ?? null,
        customEmoji ?? null,
        customStatusExpiry
    );

    // The account changed while the save was in flight: the gateway socket and
    // the stored status now belong to the new account, so drop the
    // continuation instead of applying the previous account's choice.
    if (ownerAccountId !== accountScope()) return;

    if (result.error) {
        window.showToast('Failed to update status: ' + result.error.message, 'error');
        return;
    }

    // Persist the last chosen status only once the server has accepted it;
    // a refused write must not abort the presence update itself. Writing it
    // before the request left a rejected choice in
    // 'plexichat-connected-status', so reopening settings showed a status
    // that was never saved.
    try {
        localStorage.setItem('plexichat-connected-status', status);
    } catch {
        // Session-only preference.
    }

    if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
        WebSocketManager.updatePresence(
            status,
            customStatus ?? null,
            customEmoji ?? null,
            customStatusExpiry
        );
    }

    window.showToast('Status updated!', 'success');
}

async function handlePresenceSubmit(e) {
    e.preventDefault();

    const status = document.getElementById('presence-status')?.value;
    if (!status) return;
    // Same owner pin as handleStatusSubmit.
    const ownerAccountId = accountScope();

    const result = await PlexiAPI.updatePresence(status);

    if (ownerAccountId !== accountScope()) return;

    if (result.error) {
        window.showToast('Failed to update presence: ' + result.error.message, 'error');
        return;
    }

    // Persist only after the server accepts the change (see
    // handleStatusSubmit): a refused write must not abort the presence
    // update itself, and a failed save must not become the status shown
    // on the next open.
    try {
        localStorage.setItem('plexichat-connected-status', status);
    } catch {
        // Session-only preference.
    }

    if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
        WebSocketManager.updatePresence(status);
    }

    window.showToast('Presence updated!', 'success');
}

// Attach to window for backward compatibility
window.loadUser = loadUser;
window.updateAccountDisplay = updateAccountDisplay;
window.load2FAStatus = load2FAStatus;
window.startEnable2FA = startEnable2FA;
window.doEnable2FA = doEnable2FA;
window.showDisable2FA = showDisable2FA;
window.copyUserId = copyUserId;
window.showEditModal = showEditModal;
window.showPasswordModal = showPasswordModal;
window.handleEditSubmit = handleEditSubmit;
window.handleStatusSubmit = handleStatusSubmit;
window.handlePresenceSubmit = handlePresenceSubmit;

// ES module exports
export { currentUser, twoFASecret, twoFABackupCodes, loadUser, updateAccountDisplay, load2FAStatus,
    startEnable2FA, doEnable2FA, showDisable2FA, copyUserId,
    showEditModal, showPasswordModal, handleEditSubmit, handleStatusSubmit, handlePresenceSubmit };

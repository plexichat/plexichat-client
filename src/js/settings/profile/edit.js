/**
 * Settings Module - Profile Edit
 * @module settings/profile/edit
 */

import { currentUser } from '../state.js';
import { PlexiAPI } from '../../api.js';
import { loadUser } from '../account/index.js';
import { doEnable2FA } from '../security/twofa.js';
import { captureBaseline } from '../edit-modal-dirty.js';

/**
 * Shows the edit modal for a specific field
 * @param {string} field - Field to edit (username, email, password, 2fa-password)
 * @function
 * @export
 * @name showEditModal
 */
export function showEditModal(field) {
    const modal = document.getElementById('edit-modal');
    const title = document.getElementById('edit-modal-title');
    const label = document.getElementById('edit-label');
    const input = document.getElementById('edit-input');
    const passwordGroup = document.getElementById('password-confirm-group');
    const error = document.getElementById('edit-error');

    if (!modal || !input) return;

    input.dataset.field = field;
    error.textContent = '';

    switch (field) {
        case 'username':
            title.textContent = 'Change Username';
            label.textContent = 'New Username';
            input.type = 'text';
            input.value = currentUser?.username || '';
            passwordGroup?.classList.add('hidden');
            break;
        case 'email':
            title.textContent = 'Change Email';
            label.textContent = 'New Email';
            input.type = 'email';
            input.value = currentUser?.email || '';
            passwordGroup?.classList.add('hidden');
            break;
        case 'password':
            title.textContent = 'Change Password';
            label.textContent = 'New Password';
            input.type = 'password';
            input.value = '';
            passwordGroup?.classList.remove('hidden');
            break;
        case '2fa-password':
            title.textContent = 'Enable Two-Factor Authentication';
            label.textContent = 'Enter your password to continue';
            input.type = 'password';
            input.value = '';
            passwordGroup?.classList.add('hidden');
            break;
    }

    // Record clean values so the close handlers can warn before discarding
    // anything the user types. Two slots: the main input and the
    // current-password field (which starts empty for the password flow).
    captureBaseline('edit-modal-input', input.value);
    captureBaseline('edit-modal-password', document.getElementById('current-password')?.value);

    modal.classList.remove('hidden');
    input.focus();
}

/**
 * Shows the password change modal
 * @function
 * @export
 * @name showPasswordModal
 */
export function showPasswordModal() {
    showEditModal('password');
}

/**
 * Handles the edit form submission
 * @param {Event} e - Submit event
 * @async
 * @function
 * @export
 * @name handleEditSubmit
 */
export async function handleEditSubmit(e) {
    e.preventDefault();

    const input = document.getElementById('edit-input');
    const field = input?.dataset.field;
    const value = input?.value.trim();
    const error = document.getElementById('edit-error');

    // Guard against a double submit: nothing here disabled the button or set
    // aria-busy, so a double-click issued two PATCH /users/@me requests. The
    // loser could surface its error after the winner had already closed the
    // modal, leaving a stale message behind.
    const submitBtn = e.target?.querySelector('button[type="submit"]');
    if (submitBtn?.disabled) return;

    if (!value) {
        error.textContent = 'This field is required.';
        return;
    }

    const data = {};

    if (field === '2fa-password') {
        document.getElementById('edit-modal')?.classList.add('hidden');
        error.textContent = '';
        doEnable2FA(value);
        return;
    }

    if (field === 'password') {
        const currentPassword = document.getElementById('current-password')?.value;
        if (!currentPassword) {
            error.textContent = 'Current password is required.';
            return;
        }
        data.password = value;
        data.current_password = currentPassword;
    } else {
        data[field] = value;
    }

    const originalLabel = submitBtn?.textContent;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        if (originalLabel) submitBtn.textContent = 'Saving…';
    }

    let result;
    try {
        result = await PlexiAPI.updateMe(data);
    } catch (err) {
        console.error('Failed to save settings:', err);
        error.textContent = 'Failed to save. Please try again.';
        return;
    } finally {
        // Always re-enable, so a failed save does not lock the form.
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            if (originalLabel) submitBtn.textContent = originalLabel;
        }
    }

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid current password';
        else if (result.error.code === 409) errorMsg = 'Username or email already taken';
        else if (result.error.code === 400) errorMsg = 'Invalid input';
        error.textContent = errorMsg;
        return;
    }

    document.getElementById('edit-modal')?.classList.add('hidden');
    error.textContent = '';
    await loadUser();
    window.showToast('Settings updated!', 'success');
}
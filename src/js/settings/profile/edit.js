/**
 * Settings Module - Profile Edit
 * @module settings/profile/edit
 */

import { currentUser } from '../state.js';
import { PlexiAPI } from '../../api.js';
import { loadUser } from '../account/index.js';
import { doEnable2FA } from '../security/twofa.js';
import { captureBaseline } from '../edit-modal-dirty.js';

// ─── field-level error association ─────────────────────────────────────────────
// The visible validation error lives in #edit-error at the bottom of the form.
// On its own it does not tell a keyboard or screen-reader user which control is
// wrong. Wire it to the offending control with aria-invalid + aria-describedby
// while keeping the same visible text, and clear both on correction so a stale
// error is never replayed on the next open.
const EDIT_ERROR_ID = 'edit-error';
const EDIT_ERROR_HANDLER = Symbol('pcxEditErrorHandler');

function clearEditError(input) {
    const error = document.getElementById(EDIT_ERROR_ID);
    if (error) error.textContent = '';
    if (!input) return;
    input.removeAttribute('aria-invalid');
    const describedBy = (input.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== EDIT_ERROR_ID);
    if (describedBy.length) input.setAttribute('aria-describedby', describedBy.join(' '));
    else input.removeAttribute('aria-describedby');
    const handler = input[EDIT_ERROR_HANDLER];
    if (handler) {
        input.removeEventListener('input', handler);
        delete input[EDIT_ERROR_HANDLER];
    }
}

function showEditError(input, message) {
    const error = document.getElementById(EDIT_ERROR_ID);
    if (error) error.textContent = message || '';
    if (!input || !message) return;
    clearEditError(input);
    if (error) error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    const describedBy = (input.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter(Boolean);
    if (!describedBy.includes(EDIT_ERROR_ID)) describedBy.push(EDIT_ERROR_ID);
    input.setAttribute('aria-describedby', describedBy.join(' '));
    input.focus();

    const onCorrection = () => {
        if (input.getAttribute('aria-invalid') === 'true') clearEditError(input);
    };
    input[EDIT_ERROR_HANDLER] = onCorrection;
    input.addEventListener('input', onCorrection);
}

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

    if (!modal || !input) return;

    input.dataset.field = field;
    // WCAG 1.3.5: this single input is reused for several kinds of personal
    // data, so its autocomplete token must follow the field being edited.
    const autocompleteByField = {
        username: 'username',
        email: 'email',
        password: 'new-password',
        '2fa-password': 'current-password',
    };
    const autocompleteToken = autocompleteByField[field];
    if (autocompleteToken) input.setAttribute('autocomplete', autocompleteToken);
    // A previous attempt's error must not follow the user into a different
    // field: clear the visible message and both controls' invalid state.
    clearEditError(input);
    clearEditError(document.getElementById('current-password'));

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
    const currentPasswordInput = document.getElementById('current-password');
    const field = input?.dataset.field;
    const value = input?.value.trim();

    // Guard against a double submit: nothing here disabled the button or set
    // aria-busy, so a double-click issued two PATCH /users/@me requests. The
    // loser could surface its error after the winner had already closed the
    // modal, leaving a stale message behind.
    const submitBtn = e.target?.querySelector('button[type="submit"]');
    if (submitBtn?.disabled) return;

    if (!value) {
        showEditError(input, 'Enter a value before saving.');
        return;
    }

    const data = {};

    if (field === '2fa-password') {
        document.getElementById('edit-modal')?.classList.add('hidden');
        clearEditError(input);
        doEnable2FA(value);
        return;
    }

    if (field === 'password') {
        const currentPassword = currentPasswordInput?.value;
        if (!currentPassword) {
            showEditError(currentPasswordInput, 'Enter your current password.');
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
        showEditError(input, 'Could not save. Check your connection and try again.');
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
        let invalidInput = field === 'password' ? currentPasswordInput : input;
        if (result.error.code === 401) {
            errorMsg = 'Incorrect current password. Check it and try again.';
            invalidInput = currentPasswordInput;
        } else if (result.error.code === 409) {
            errorMsg = 'That username or email is already in use. Choose another.';
        } else if (result.error.code === 400) {
            // The server's bare "Invalid input" is not actionable; explain what
            // the user can change instead of replaying the generic text.
            errorMsg = (errorMsg && !/^\s*invalid input\s*$/i.test(errorMsg))
                ? errorMsg
                : `Please check the ${document.getElementById('edit-label')?.textContent?.trim() || 'value'} and try again.`;
        }
        showEditError(invalidInput, errorMsg || 'Could not save. Please try again.');
        return;
    }

    document.getElementById('edit-modal')?.classList.add('hidden');
    clearEditError(input);
    await loadUser();
    window.showToast('Settings updated!', 'success');
}
/**
 * Settings Module - Profile Edit
 * @module settings/profile/edit
 */

import { currentUser } from '../state.js';
import { PlexiAPI } from '../../api.js';
import { loadUser } from '../account/index.js';
import { doEnable2FA } from '../security/twofa.js';
import { captureBaseline, clearBaseline } from '../edit-modal-dirty.js';
import { clearFieldError, flagFieldError } from '../../app/form-field-errors.js';
import { openModal, closeModal } from '../../ui/modal.js';

// ─── field-level error association ─────────────────────────────────────────────
// The visible validation error lives in #edit-error at the bottom of the form.
// On its own it does not tell a keyboard or screen-reader user which control is
// wrong. Route it through the shared helper so the message is also an assertive
// alert (role=alert, aria-live=assertive), not visible-only text: the offending
// control is flagged with aria-invalid, linked via aria-describedby, focused,
// and cleared on the first correction. The visible copy is left untouched.
const EDIT_ERROR_ID = 'edit-error';

// The server treats a password, email or username change as a sensitive
// credential change and re-verifies the account password before applying it.
// All three must therefore ask for (and send) the current password, or the
// request can only fail server-side.
const PASSWORD_CHALLENGE_FIELDS = new Set(['password', 'email', 'username']);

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
            title.textContent = 'Change Username';
            label.textContent = 'New Username';
            input.type = 'text';
            input.value = currentUser?.username || '';
            break;
        case 'email':
            title.textContent = 'Change Email';
            label.textContent = 'New Email';
            input.type = 'email';
            input.value = currentUser?.email || '';
            break;
        case 'password':
            title.textContent = 'Change Password';
            label.textContent = 'New Password';
            input.type = 'password';
            input.value = '';
            break;
        case '2fa-password':
            title.textContent = 'Enable Two-Factor Authentication';
            label.textContent = 'Enter your password to continue';
            input.type = 'password';
            input.value = '';
            break;
    }

    // Email and username edits need the same current-password challenge as a
    // password change (the server rejects them otherwise), so only hide the
    // field for flows that do not re-authenticate.
    const needsPasswordChallenge = PASSWORD_CHALLENGE_FIELDS.has(field);
    passwordGroup?.classList.toggle('hidden', !needsPasswordChallenge);
    const currentPasswordInput = document.getElementById('current-password');
    if (currentPasswordInput) {
        if (needsPasswordChallenge) currentPasswordInput.setAttribute('aria-required', 'true');
        else currentPasswordInput.removeAttribute('aria-required');
    }

    // Record clean values so the close handlers can warn before discarding
    // anything the user types. Two slots: the main input and the
    // current-password field (which starts empty for the password flow).
    captureBaseline('edit-modal-input', input.value);
    captureBaseline('edit-modal-password', document.getElementById('current-password')?.value);

    // Route the Change Password / profile Edit dialog through the shared
    // modal stack so it is announced as a named dialog, receives initial
    // focus and traps Tab. A raw .hidden toggle left dismissal to drop
    // keyboard focus to <body>.
    openModal('edit-modal');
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
        // The submitted value is not an abandoned draft: clear the dirty
        // baselines so the shared stack's unsaved-changes veto does not prompt
        // on this programmatic close.
        clearBaseline('edit-modal-input');
        clearBaseline('edit-modal-password');
        closeModal('edit-modal');
        clearEditError(input);
        const outcome = await doEnable2FA(value);
        // A 401 rejects the gate password itself. Closing the modal first and
        // fire-and-forgetting left that rejection toast-only: focus returned
        // to the opener, no field was flagged, and the user had to reopen the
        // gate blind. Reopen it and route the message through the same
        // field-error contract as the other edit paths (flagged, linked,
        // focused, cleared on correction). Other failures (409 already
        // enabled, network, 500) are not the password field's fault and keep
        // the toast + live-region announcement doEnable2FA already made.
        if (outcome?.code === 401) {
            showEditModal('2fa-password');
            showEditError(input, outcome.message || 'Invalid password');
        }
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
    } else if (PASSWORD_CHALLENGE_FIELDS.has(field)) {
        // Email/username changes are re-authenticated server-side too; without
        // the challenge the PATCH can only be rejected.
        const currentPassword = currentPasswordInput?.value;
        if (!currentPassword) {
            showEditError(currentPasswordInput, 'Enter your current password.');
            return;
        }
        data[field] = value;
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
        // Both a password change and a sensitive email/username change answer
        // a bad current password with 403; 401 is kept for older servers.
        if (result.error.code === 401 || result.error.code === 403) {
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

    // Saved successfully: no unsaved draft remains, so clear the baselines
    // before closing through the stack's veto.
    clearBaseline('edit-modal-input');
    clearBaseline('edit-modal-password');
    closeModal('edit-modal');
    clearEditError(input);
    await loadUser();
    window.showToast('Settings updated!', 'success');
}
/**
 * Settings Module - Account Delete
 * @module settings/account/delete
 */

import { currentUser } from '../state.js';
import { PlexiAPI } from '../../api.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { flagFieldError, clearFieldError } from '../../app/form-field-errors.js';

/**
 * Sets up the delete account functionality
 * @function
 * @export
 * @name setupDeleteAccount
 */
export function setupDeleteAccount() {
    const deleteBtn = document.getElementById('delete-account-btn');
    const modal = document.getElementById('delete-account-modal');
    const form = document.getElementById('delete-account-form');
    const twofaGroup = document.getElementById('delete-2fa-group');
    const error = document.getElementById('delete-account-error');

    if (!deleteBtn || !modal || !form) return;

    // Cancel and backdrop dismissals must hand focus back to the opener too.
    // The generic settings close handler only toggles .hidden, which drops
    // keyboard users on <body> after a destructive confirmation.
    modal.querySelector('.modal-overlay')?.addEventListener('click', () => closeModal('delete-account-modal'));
    modal.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => closeModal('delete-account-modal')));

    deleteBtn.addEventListener('click', () => {
        form.reset();
        error.textContent = '';
        clearFieldError('delete-password', 'delete-account-error');
        clearFieldError('delete-2fa-code', 'delete-account-error');

        if (twofaGroup) {
            twofaGroup.style.display = currentUser?.totp_enabled ? 'block' : 'none';
        }

        // Route the destructive confirmation through the shared modal stack so
        // it is announced as a named dialog, receives initial focus and traps
        // Tab. A raw .hidden toggle left focus stranded on <body>.
        openModal('delete-account-modal');
        document.getElementById('delete-password')?.focus();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const password = document.getElementById('delete-password').value;
        const code = document.getElementById('delete-2fa-code').value.trim();
        const submitBtn = form.querySelector('button[type="submit"]');

        submitBtn.disabled = true;
        // The disabled attribute alone does not tell assistive tech that the
        // request is still in flight. Mark the button busy for the duration of
        // the async deletion so screen readers can announce progress, and clear
        // it on every path that hands control back to the user.
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.dataset.originalText = 'Confirm Deletion';
        submitBtn.innerHTML = window.renderSpinner('sm') + ' Scheduling Deletion...';
        error.textContent = '';
        // A retry must not keep either credential flagged from a prior attempt.
        clearFieldError('delete-password', 'delete-account-error');
        clearFieldError('delete-2fa-code', 'delete-account-error');

        try {
            const result = await PlexiAPI.deleteAccount(password, code || null);

            if (result.error) {
                const serverMessage = String(result.error.message || '');
                const namesBoth = /password or (?:2fa )?code/i.test(serverMessage);
                const namesPassword = /incorrect password|invalid password/i.test(serverMessage);
                const namesCode = /invalid (?:2fa )?code|2fa code required/i.test(serverMessage);
                // A credential rejection must flag the field it actually
                // names (WCAG 3.3.1), like the disable-2FA gate: its 401s are
                // distinguishable ("Invalid password" vs "Invalid 2FA code"),
                // while this route collapses both into one generic
                // "Invalid password or 2FA code" (400 from the current
                // server, 401 from older ones). Flagging the password for
                // every rejection -- including a code-only 401, a 429 or a
                // 500 whose credentials may be correct -- sent the user to
                // fix the wrong field. A generic rejection flags both
                // credential fields and focuses the first; non-credential
                // failures stay banner-only on the assertive error region.
                const isCredentialRejection = result.error.code === 401
                    || (result.error.code === 400 && (namesBoth || namesPassword || namesCode));
                if (isCredentialRejection) {
                    if (namesPassword && !namesCode && !namesBoth) {
                        flagFieldError('delete-password', 'delete-account-error', 'Invalid password');
                    } else if (namesCode && !namesPassword && !namesBoth) {
                        flagFieldError('delete-2fa-code', 'delete-account-error', 'Invalid 2FA code');
                    } else {
                        const errorMsg = 'Invalid password or 2FA code';
                        flagFieldError('delete-2fa-code', 'delete-account-error', errorMsg);
                        flagFieldError('delete-password', 'delete-account-error', errorMsg);
                    }
                } else {
                    const errorMsg = result.error.code === 400
                        ? 'Validation failed: ' + result.error.message
                        : result.error.message;
                    error.textContent = errorMsg;
                }
                submitBtn.disabled = false;
                submitBtn.removeAttribute('aria-busy');
                submitBtn.textContent = 'Confirm Deletion';
            } else {
                window.showToast('Account scheduled for deletion. Logging out...', 'success');
                closeModal('delete-account-modal');

                setTimeout(() => {
                    try {
                        localStorage.removeItem('plexichat-token');
                    } catch {
                        // Blocked storage must not stop the post-deletion redirect.
                    }
                    window.location.replace('/login?deleted=1');
                }, 2000);
            }
        } catch {
            error.textContent = 'Failed to schedule deletion. Please try again.';
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            submitBtn.textContent = 'Confirm Deletion';
        }
    });
}

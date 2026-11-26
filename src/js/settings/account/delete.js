/**
 * Settings Module - Account Delete
 * @module settings/account/delete
 */

import { currentUser } from '../state.js';
import { PlexiAPI } from '../../api.js';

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

    deleteBtn.addEventListener('click', () => {
        form.reset();
        error.textContent = '';

        if (twofaGroup) {
            twofaGroup.style.display = currentUser?.totp_enabled ? 'block' : 'none';
        }

        modal.classList.remove('hidden');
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

        try {
            const result = await PlexiAPI.deleteAccount(password, code || null);

            if (result.error) {
                let errorMsg = result.error.message;
                if (result.error.code === 401) errorMsg = 'Invalid password or 2FA code';
                else if (result.error.code === 400) errorMsg = 'Validation failed: ' + result.error.message;
                error.textContent = errorMsg;
                submitBtn.disabled = false;
                submitBtn.removeAttribute('aria-busy');
                submitBtn.textContent = 'Confirm Deletion';
            } else {
                window.showToast('Account scheduled for deletion. Logging out...', 'success');
                modal.classList.add('hidden');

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

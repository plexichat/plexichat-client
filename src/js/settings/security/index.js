/**
 * Settings Module - Security Index
 * @module settings/security
 */

import { load2FAStatus, setup2FAListeners } from './twofa.js';
import { loadPasskeys, showAddPasskeyModal, hideAddPasskeyModal, handleAddPasskey } from './passkeys.js';

/**
 * Initializes the security section
 * @async
 * @function
 * @export
 * @name initSecurity
 */
export async function initSecurity() {
    setup2FAListeners();
    setupPasskeyListeners();
    await load2FAStatus();
}

/**
 * Sets up passkey event listeners
 * @function
 * @export
 * @name setupPasskeyListeners
 */
export function setupPasskeyListeners() {
    const addPasskeyBtn = document.getElementById('add-passkey-btn');
    const cancelAddPasskeyBtn = document.getElementById('cancel-add-passkey-btn');
    const addPasskeyForm = document.getElementById('add-passkey-form');

    if (addPasskeyBtn) {
        if (window.PublicKeyCredential) {
            addPasskeyBtn.style.display = 'inline-flex';
            addPasskeyBtn.addEventListener('click', showAddPasskeyModal);
        }
    }

    if (cancelAddPasskeyBtn) {
        cancelAddPasskeyBtn.addEventListener('click', hideAddPasskeyModal);
    }

    if (addPasskeyForm) {
        addPasskeyForm.addEventListener('submit', handleAddPasskey);
    }

    const securityLink = document.querySelector('a[href="#security"]');
    if (securityLink) {
        securityLink.addEventListener('click', () => {
            setTimeout(loadPasskeys, 100);
        });
    }

    if (window.location.hash === '#security') {
        loadPasskeys();
    }
}

// Re-exports for backward compatibility
export { loadPasskeys, showAddPasskeyModal, hideAddPasskeyModal, handleAddPasskey, revokePasskey, renamePasskey } from './passkeys.js';
export { currentUser, setCurrentUser } from '../state.js';
export { load2FAStatus, setup2FAListeners, startEnable2FA, doEnable2FA, handleDisable2FA, handleConfirm2FA, handleCancel2FA, showDisable2FA, cancelDisable2FA } from './twofa.js';
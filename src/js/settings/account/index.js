/**
 * Settings Module - Account Index
 * @module settings/account
 */

import { currentUser, setCurrentUser } from '../state.js';
import { showToast } from '../utils.js';
import { PlexiAPI } from '../../api.js';
import { loadSavedTheme } from '../appearance/index.js';
import { loadCloudSettingsForSettingsPage } from './cloud-settings.js';

/**
 * Initializes the account section
 * @async
 * @function
 * @export
 * @name initAccount
 */
export async function initAccount() {
    await loadSavedTheme();
    await loadCloudSettingsForSettingsPage();
    await loadUser();
}

/**
 * Loads the current user data from the API
 * @async
 * @function
 * @export
 * @name loadUser
 */
export async function loadUser() {
    try {
        console.log('Loading user data...');
        const result = await PlexiAPI.getMe(false);
        console.log('User API response:', result);

        if (result.error) {
            if (result.error.code === 401 || result.error.code === 403) {
                handleAuthFailure('Settings auth failed: ' + result.error.message);
                return;
            }
            console.error('Failed to load user:', result.error);
            showToast('Failed to load user data: ' + (result.error.message || 'Unknown error'), 'error');
            return;
        }

        const user = result.user || result;
        setCurrentUser(user);
        console.log('Current user set to:', currentUser);
        updateAccountDisplay();
    } catch (err) {
        console.error('Exception loading user:', err);
        showToast('Network error loading user data', 'error');
    }
}

/**
 * Updates the account display with current user data
 * @function
 * @export
 * @name updateAccountDisplay
 */
export function updateAccountDisplay() {
    if (!currentUser) {
        console.warn('updateAccountDisplay called but currentUser is null');
        return;
    }

    console.log('Updating account display with:', currentUser);

    const usernameEl = document.getElementById('account-username');
    const emailEl = document.getElementById('account-email');
    const idEl = document.getElementById('account-id');

    if (usernameEl) usernameEl.textContent = currentUser.username || 'Unknown';
    if (emailEl) emailEl.textContent = currentUser.email || 'Not set';
    if (idEl) idEl.textContent = currentUser.id || 'Unknown';

    const avatar = document.getElementById('account-avatar');
    if (avatar) {
        if (typeof renderAvatar === 'function') {
            renderAvatar(avatar, currentUser);
        } else {
            const color = typeof getAvatarColor === 'function'
                ? getAvatarColor(currentUser.id)
                : '#4ade80';
            avatar.style.background = color;
            avatar.style.backgroundImage = 'none';
        }
    }
}

// Re-export state for backward compatibility
export { currentUser, setCurrentUser } from '../state.js';
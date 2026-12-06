/**
 * Settings Module - Logout
 * @module settings/logout
 */

import { PlexiAPI } from '../api.js';

/**
 * Sets up the logout functionality
 * @function
 * @export
 * @name setupLogout
 */
export function setupLogout() {
    const handleLogout = async (e) => {
        if (e) e.preventDefault();

        if (!confirm('Are you sure you want to log out?')) return;

        try {
            if (window.PlexiCrypto) {
                try {
                    await PlexiCrypto.clear();
                } catch (err) {
                    console.warn('Crypto clear failed:', err);
                }
            }

            if (typeof clearCache === 'function') {
                try {
                    await clearCache();
                } catch (err) {
                    console.warn('Cache clear failed:', err);
                }
            }

            try {
                await PlexiAPI.logout();
            } catch (err) {
                console.warn('API logout failed:', err);
            }
        } finally {
            setTimeout(() => {
                if (typeof handleAuthFailure === 'function') {
                    handleAuthFailure('User logged out');
                } else {
                    console.warn('handleAuthFailure not found, performing manual redirect');
                    try {
                        localStorage.removeItem('plexichat-token');
                    } catch {
                        // Blocked storage must not stop the forced logout.
                    }
                    window.location.replace('/login?force_logout=1');
                }
            }, 500);
        }
    };

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', handleLogout);
    }

    const logoutBtnSettings = document.getElementById('logout-btn-settings');
    if (logoutBtnSettings) {
        logoutBtnSettings.addEventListener('click', handleLogout);
    }
}
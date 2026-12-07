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
    const logoutButtons = [
        document.getElementById('logout-btn'),
        document.getElementById('logout-btn-settings'),
    ].filter(Boolean);

    // Teardown before the redirect (crypto clear, IndexedDB deletes and the
    // network logout) can take seconds, and the redirect itself waits another
    // 500 ms. Without a fence the trigger still looks idle, and a second
    // activation re-runs the whole destructive sequence and stacks a second
    // redirect. Latch until the page is replaced.
    let loggingOut = false;

    const handleLogout = async (e) => {
        if (e) e.preventDefault();
        if (loggingOut) return;

        if (!confirm('Are you sure you want to log out?')) return;

        loggingOut = true;
        for (const btn of logoutButtons) {
            btn.setAttribute('aria-busy', 'true');
            btn.setAttribute('aria-disabled', 'true');
            btn.textContent = 'Logging out…';
        }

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

    for (const btn of logoutButtons) {
        btn.addEventListener('click', handleLogout);
    }
}

/**
 * Blocking actions
 */

/**
 * Block a user
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when blocked, null when refused or cancelled
 */
export async function blockUser(userId) {
    if (!confirm('Are you sure you want to block this user?')) return null;

    const result = await PlexiAPI.blockUser(userId);
    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 400) errorMsg = 'Cannot block yourself';
        else if (result.error.code === 404) errorMsg = 'User not found';
        else if (result.error.code === 409) errorMsg = 'User already blocked';

        window.showToast(errorMsg, 'error');
        return null;
    }

    window.showToast('User blocked', 'success');
    await loadFriendsList();
    return true;
}

/**
 * Unblock a user
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when unblocked, null when refused
 */
export async function unblockUser(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        window.showToast('Failed to unblock user: ' + result.error.message, 'error');
        return null;
    }

    window.showToast('User unblocked', 'success');
    await loadFriendsList();
    return true;
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
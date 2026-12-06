/**
 * Friendship actions
 */

import { announceFriendActionResult } from './action-status.js';

/**
 * Remove a friend
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when removed, null when refused or cancelled
 */
export async function removeFriend(userId) {
    if (!confirm('Are you sure you want to remove this friend?')) return null;

    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        window.showToast('Failed to remove friend: ' + result.error.message, 'error');
        announceFriendActionResult('Failed to remove friend: ' + result.error.message);
        return null;
    }

    window.showToast('Friend removed', 'success');
    announceFriendActionResult('Friend removed');
    await loadFriendsList();
    return true;
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
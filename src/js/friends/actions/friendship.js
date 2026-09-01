/**
 * Friendship actions
 */

/**
 * Remove a friend
 * @param {string|number} userId - User ID
 * @returns {Promise<void>}
 */
export async function removeFriend(userId) {
    if (!confirm('Are you sure you want to remove this friend?')) return;

    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        window.showToast('Failed to remove friend: ' + result.error.message, 'error');
        return;
    }

    window.showToast('Friend removed', 'success');
    await loadFriendsList();
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
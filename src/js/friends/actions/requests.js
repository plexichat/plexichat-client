/**
 * Friend request actions
 */

/**
 * Send a friend request
 * @param {string|number} identifier - User ID or username
 * @param {string} [message] - Optional message
 * @returns {Promise<void>}
 */
export async function sendFriendRequest(identifier, message = null) {
    const normalizedIdentifier = String(identifier || '').trim();
    let userId = normalizedIdentifier;

    // Support both user ID and username lookup
    if (!/^\d+$/.test(normalizedIdentifier)) {
        // Resolve username -> user_id via the public search endpoint
        const cleaned = normalizedIdentifier.replace(/^@/, '');
        const lookup = await PlexiAPI.searchUserByUsername(cleaned);
        if (lookup.error || !lookup.id) {
            if (lookup.error && lookup.error.code === 404) {
                window.showToast(`No user found with username "${cleaned}".`, 'error');
            } else {
                window.showToast('User not found.', 'error');
            }
            return;
        }
        userId = String(lookup.id);
    }

    userId = String(userId).trim();
    if (!/^\d{1,20}$/.test(userId)) {
        window.showToast('Invalid user ID.', 'error');
        return;
    }

    const result = await PlexiAPI.sendFriendRequest(userId, message);
    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 400) errorMsg = 'Cannot send friend request to yourself';
        else if (result.error.code === 403) errorMsg = 'This user has blocked you';
        else if (result.error.code === 404) errorMsg = 'User not found';
        else if (result.error.code === 409) errorMsg = 'Friend request already sent or already friends';

        window.showToast(errorMsg, 'error');
        return;
    }

    window.showToast('Friend request sent!', 'success');
    await loadFriendsList();
}

/**
 * Accept a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<void>}
 */
export async function acceptFriendRequest(userId) {
    const result = await PlexiAPI.acceptFriendRequest(userId);
    if (result.error) {
        window.showToast('Failed to accept friend request: ' + result.error.message, 'error');
        return;
    }

    window.showToast('Friend request accepted!', 'success');
    await loadFriendsList();
}

/**
 * Decline a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<void>}
 */
export async function declineFriendRequest(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        window.showToast('Failed to decline friend request: ' + result.error.message, 'error');
        return;
    }

    window.showToast('Friend request declined', 'success');
    await loadFriendsList();
}

/**
 * Cancel a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<void>}
 */
export async function cancelFriendRequest(userId) {
    const result = await PlexiAPI.removeRelationship(userId);
    if (result.error) {
        window.showToast('Failed to cancel friend request: ' + result.error.message, 'error');
        return;
    }

    window.showToast('Friend request cancelled', 'success');
    await loadFriendsList();
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
/**
 * Friend request actions
 */

// In-flight friend-request mutations, keyed to the signed-in account so a
// same-tab account switch cannot inherit another account's guard. A rapid
// double-click on Send/Decline/Cancel must not fire the same mutation twice;
// the key is released in `finally` so a refused mutation can be retried.
let _requestAccountScope = null;
const _requestsInFlight = new Set();

function _requestKey(action, userId) {
    const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const id = state?.currentUser?.id ?? state?.currentUser?.user_id;
    const scope = id == null ? '' : String(id);
    if (scope !== _requestAccountScope) {
        // A different account owns the cache now: drop every guard left by the
        // previous one so a late release cannot suppress this account's action.
        _requestAccountScope = scope;
        _requestsInFlight.clear();
    }
    return `${scope}|${action}|${String(userId)}`;
}

/**
 * Send a friend request
 * @param {string|number} identifier - User ID or username
 * @param {string} [message] - Optional message
 * @returns {Promise<boolean|null>} true when sent, null when refused, so a
 *   caller can keep its dialog open instead of dismissing it on failure.
 */
export async function sendFriendRequest(identifier, message = null) {
    const normalizedIdentifier = String(identifier || '').trim();
    // The Add Friend modal closes only after the awaited call, so a rapid
    // double-click used to POST the same request twice. Reuse the account-
    // scoped request guard; the key is released in `finally` so a refused
    // send can be retried.
    const key = _requestKey('send', normalizedIdentifier);
    if (_requestsInFlight.has(key)) return null;
    _requestsInFlight.add(key);
    try {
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
                return null;
            }
            userId = String(lookup.id);
        }

        userId = String(userId).trim();
        if (!/^\d{1,20}$/.test(userId)) {
            window.showToast('Invalid user ID.', 'error');
            return null;
        }

        const result = await PlexiAPI.sendFriendRequest(userId, message);
        if (result.error) {
            let errorMsg = result.error.message;
            if (result.error.code === 400) errorMsg = 'Cannot send friend request to yourself';
            else if (result.error.code === 403) errorMsg = 'This user has blocked you';
            else if (result.error.code === 404) errorMsg = 'User not found';
            else if (result.error.code === 409) errorMsg = 'Friend request already sent or already friends';

            window.showToast(errorMsg, 'error');
            return null;
        }

        window.showToast('Friend request sent!', 'success');
        await loadFriendsList();
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
}

/**
 * Accept a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when accepted, null when refused
 */
export async function acceptFriendRequest(userId) {
    const result = await PlexiAPI.acceptFriendRequest(userId);
    if (result.error) {
        window.showToast('Failed to accept friend request: ' + result.error.message, 'error');
        return null;
    }

    window.showToast('Friend request accepted!', 'success');
    await loadFriendsList();
    return true;
}

/**
 * Decline a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when declined, null when refused
 */
export async function declineFriendRequest(userId) {
    const key = _requestKey('decline', userId);
    if (_requestsInFlight.has(key)) return null;
    _requestsInFlight.add(key);
    try {
        const result = await PlexiAPI.removeRelationship(userId);
        if (result.error) {
            window.showToast('Failed to decline friend request: ' + result.error.message, 'error');
            return null;
        }

        window.showToast('Friend request declined', 'success');
        await loadFriendsList();
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
}

/**
 * Cancel a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when cancelled, null when refused
 */
export async function cancelFriendRequest(userId) {
    const key = _requestKey('cancel', userId);
    if (_requestsInFlight.has(key)) return null;
    _requestsInFlight.add(key);
    try {
        const result = await PlexiAPI.removeRelationship(userId);
        if (result.error) {
            window.showToast('Failed to cancel friend request: ' + result.error.message, 'error');
            return null;
        }

        window.showToast('Friend request cancelled', 'success');
        await loadFriendsList();
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
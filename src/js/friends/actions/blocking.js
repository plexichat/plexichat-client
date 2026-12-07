/**
 * Blocking actions
 */

import { announceFriendActionResult } from './action-status.js';

// In-flight relationship mutations (block/unblock), keyed to the signed-in
// account so a same-tab account switch cannot inherit another account's guard.
// A rapid double-click on Block/Unblock must not fire the same mutation twice;
// the key is released in `finally` so a refused mutation can be retried.
let _mutationAccountScope = null;
const _mutationsInFlight = new Set();

function _mutationKey(action, userId) {
    const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const id = state?.currentUser?.id ?? state?.currentUser?.user_id;
    const scope = id == null ? '' : String(id);
    if (scope !== _mutationAccountScope) {
        // A different account owns the cache now: drop every guard left by the
        // previous one so a late release cannot suppress this account's action.
        _mutationAccountScope = scope;
        _mutationsInFlight.clear();
    }
    return `${scope}|${action}|${String(userId)}`;
}

/**
 * Block a user
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when blocked, null when refused or cancelled
 */
export async function blockUser(userId) {
    if (!confirm('Are you sure you want to block this user?')) return null;

    const key = _mutationKey('block', userId);
    if (_mutationsInFlight.has(key)) return null;
    _mutationsInFlight.add(key);
    try {
        const result = await PlexiAPI.blockUser(userId);
        if (result.error) {
            let errorMsg = result.error.message;
            if (result.error.code === 400) errorMsg = 'Cannot block yourself';
            else if (result.error.code === 404) errorMsg = 'User not found';
            else if (result.error.code === 409) errorMsg = 'User already blocked';

            window.showToast(errorMsg, 'error');
            announceFriendActionResult(errorMsg);
            return null;
        }

        window.showToast('User blocked', 'success');
        announceFriendActionResult('User blocked');
        await loadFriendsList();
        return true;
    } finally {
        _mutationsInFlight.delete(key);
    }
}

/**
 * Unblock a user
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when unblocked, null when refused
 */
export async function unblockUser(userId) {
    const key = _mutationKey('unblock', userId);
    if (_mutationsInFlight.has(key)) return null;
    _mutationsInFlight.add(key);
    try {
        const result = await PlexiAPI.removeRelationship(userId);
        if (result.error) {
            window.showToast('Failed to unblock user: ' + result.error.message, 'error');
            announceFriendActionResult('Failed to unblock user: ' + result.error.message);
            return null;
        }

        window.showToast('User unblocked', 'success');
        announceFriendActionResult('User unblocked');
        await loadFriendsList();
        return true;
    } finally {
        _mutationsInFlight.delete(key);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
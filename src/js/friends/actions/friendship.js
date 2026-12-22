/**
 * Friendship actions
 */

import { announceFriendActionResult } from './action-status.js';

// In-flight friendship mutations (remove), keyed to the signed-in account so
// a same-tab account switch cannot inherit another account's guard. A rapid
// double-click on Remove Friend must not fire the same irreversible DELETE
// twice; the key is released in `finally` so a refused removal can be retried.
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
 * Remove a friend
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when removed, null when refused or cancelled
 */
export async function removeFriend(userId) {
    if (!confirm('Are you sure you want to remove this friend?')) return null;

    const key = _mutationKey('remove', userId);
    if (_mutationsInFlight.has(key)) return null;
    _mutationsInFlight.add(key);
    try {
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
    } finally {
        _mutationsInFlight.delete(key);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
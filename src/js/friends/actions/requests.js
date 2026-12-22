/**
 * Friend request actions
 */

import { announceFriendActionResult } from './action-status.js';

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
                // Only an explicit 404 means the username does not exist. A
                // transport failure (code 0: offline, timeout, CORS) or a
                // server error used to fall into the same "User not found."
                // copy, which blamed the typed name for a request that never
                // completed and left the user editing a valid username.
                let lookupErrorMsg;
                if (!lookup.error) {
                    lookupErrorMsg = 'User not found.';
                } else if (lookup.error.code === 404) {
                    lookupErrorMsg = `No user found with username "${cleaned}".`;
                } else if (lookup.error.code === 0) {
                    lookupErrorMsg = 'Could not reach the server to look up that user. Check your connection and try again.';
                } else {
                    lookupErrorMsg = 'Could not look up that user right now. Please try again.';
                }
                window.showToast(lookupErrorMsg, 'error');
                announceFriendActionResult(lookupErrorMsg);
                return null;
            }
            userId = String(lookup.id);
        }

        userId = String(userId).trim();
        if (!/^\d{1,20}$/.test(userId)) {
            window.showToast('Invalid user ID.', 'error');
            announceFriendActionResult('Invalid user ID.');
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
            announceFriendActionResult(errorMsg);
            return null;
        }

        window.showToast('Friend request sent!', 'success');
        announceFriendActionResult('Friend request sent!');
        await loadFriendsList();
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
}

// A 404 from a request mutation means the request no longer exists on the
// server: it was accepted, declined or cancelled elsewhere (another tab or
// device), or the gateway event that would have removed the row was missed.
// Leaving the row mounted leaves buttons that fail identically on every
// retry, so explain the stale state and reload the roster from the server.
async function recoverFromStaleRequest() {
    const message = 'This friend request is no longer available. The friends list has been refreshed.';
    window.showToast(message, 'info');
    announceFriendActionResult(message);
    await loadFriendsList();
}

/**
 * Accept a friend request
 * @param {string|number} userId - User ID
 * @returns {Promise<boolean|null>} true when accepted, null when refused
 */
export async function acceptFriendRequest(userId) {
    // Same account-scoped re-entry guard as Decline/Cancel/Block/Unblock: the
    // sidebar row disables its own button, but the profile modal (and any
    // other caller) can still dispatch the action twice before the row is
    // replaced, which would POST the accept twice.
    const key = _requestKey('accept', userId);
    if (_requestsInFlight.has(key)) return null;
    _requestsInFlight.add(key);
    try {
        const result = await PlexiAPI.acceptFriendRequest(userId);
        if (result.error) {
            if (result.error.code === 404) {
                await recoverFromStaleRequest();
                return null;
            }
            window.showToast('Failed to accept friend request: ' + result.error.message, 'error');
            announceFriendActionResult('Failed to accept friend request: ' + result.error.message);
            return null;
        }

        window.showToast('Friend request accepted!', 'success');
        announceFriendActionResult('Friend request accepted!');
        await loadFriendsList();
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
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
            if (result.error.code === 404) {
                await recoverFromStaleRequest();
                return null;
            }
            window.showToast('Failed to decline friend request: ' + result.error.message, 'error');
            announceFriendActionResult('Failed to decline friend request: ' + result.error.message);
            return null;
        }

        window.showToast('Friend request declined', 'success');
        announceFriendActionResult('Friend request declined');
        await loadFriendsList();
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
}

// A successful cancellation rebuilds #channel-list via loadFriendsList(), which
// detaches the focused "Cancel" button. Remember whether it held focus and the
// slot it occupied among cancel buttons, then move focus to the button that
// slides into that slot (or keep a focus stop on the list when none remain).
// The rebuild itself is deferred by renderFriendsList() to a frame, so the
// refocus is deferred to the following frame to run against the new DOM.
function refocusCancelAction(list, hadFocus, slot) {
    if (!hadFocus || !list) return;
    const buttons = list.querySelectorAll('.cancel-btn');
    const nextBtn = buttons[Math.min(Math.max(slot, 0), buttons.length - 1)];
    if (nextBtn) {
        nextBtn.focus();
    } else {
        // No row left to host focus: keep a stop in the list so a keyboard
        // user is not dumped on <body>.
        if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
        list.focus();
    }
}

function captureCancelFocus() {
    const active = globalThis.document && globalThis.document.activeElement;
    const hadFocus = !!(active && active.classList && active.classList.contains('cancel-btn'));
    const list = globalThis.document && globalThis.document.getElementById('channel-list');
    const slot = (hadFocus && list)
        ? Array.prototype.indexOf.call(list.querySelectorAll('.cancel-btn'), active)
        : -1;
    return { list, hadFocus, slot };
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
    const focus = captureCancelFocus();
    try {
        const result = await PlexiAPI.removeRelationship(userId);
        if (result.error) {
            if (result.error.code === 404) {
                await recoverFromStaleRequest();
                requestAnimationFrame(() => refocusCancelAction(focus.list, focus.hadFocus, focus.slot));
                return null;
            }
            window.showToast('Failed to cancel friend request: ' + result.error.message, 'error');
            announceFriendActionResult('Failed to cancel friend request: ' + result.error.message);
            return null;
        }

        window.showToast('Friend request cancelled', 'success');
        announceFriendActionResult('Friend request cancelled');
        await loadFriendsList();
        requestAnimationFrame(() => refocusCancelAction(focus.list, focus.hadFocus, focus.slot));
        return true;
    } finally {
        _requestsInFlight.delete(key);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { loadFriendsList } from '../index.js';
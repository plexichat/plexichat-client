/**
 * Settings Module - Profile Status
 * @module settings/profile/status
 */

import { currentUser } from '../state.js';
import { writeLocalSetting } from '../storage.js';
import { PlexiAPI } from '../../api.js';

/**
 * Handles the custom status form submission
 * @param {Event} e - Submit event
 * @async
 * @function
 * @export
 * @name handleStatusSubmit
 */
export async function handleStatusSubmit(e) {
    e.preventDefault();

    const customStatus = document.getElementById('custom-status')?.value.trim();
    const customEmoji = document.getElementById('custom-emoji')?.value.trim();
    const status = document.getElementById('presence-status')?.value || 'online';

    writeLocalSetting('plexichat-connected-status', status);

    let result;
    try {
        result = await PlexiAPI.updatePresence(status, customStatus || null, customEmoji || null);
    } catch (err) {
        // PlexiAPI.request throws on a network/fetch failure (it only resolves
        // with `{error}` for HTTP responses). Without this catch a dropped
        // connection left the user with no feedback at all.
        window.showToast('Failed to update status: ' + (err?.message || String(err)), 'error');
        return;
    }

    if (result.error) {
        window.showToast('Failed to update status: ' + result.error.message, 'error');
        return;
    }

    if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
        WebSocketManager.updatePresence(status, customStatus || null, customEmoji || null);
    }

    window.showToast('Status updated!', 'success');
}

/**
 * Handles the presence form submission
 * @param {Event} e - Submit event
 * @async
 * @function
 * @export
 * @name handlePresenceSubmit
 */
export async function handlePresenceSubmit(e) {
    e.preventDefault();

    const status = document.getElementById('presence-status')?.value;
    if (!status) return;

    writeLocalSetting('plexichat-connected-status', status);

    let result;
    try {
        result = await PlexiAPI.updatePresence(status);
    } catch (err) {
        // Mirror handleStatusSubmit: a thrown network error must not vanish
        // with an unhandled rejection and no visible feedback.
        window.showToast('Failed to update presence: ' + (err?.message || String(err)), 'error');
        return;
    }

    if (result.error) {
        window.showToast('Failed to update presence: ' + result.error.message, 'error');
        return;
    }

    if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
        WebSocketManager.updatePresence(status);
    }

    window.showToast('Presence updated! This will be your default status when connected.', 'success');
}

/**
 * Copies the user ID to clipboard
 * @function
 * @export
 * @name copyUserId
 */
export function copyUserId() {
    if (currentUser?.id) {
        // Was a bare `navigator.clipboard.writeText` call followed by an
        // unconditional success toast: on a plain-http origin the write
        // rejects and the user was told it had worked.
        window.copyToClipboard(String(currentUser.id), 'User ID copied!');
    }
}
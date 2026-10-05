/**
 * Settings Module - Profile Status
 * @module settings/profile/status
 */

import { currentUser } from '../state.js';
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

    localStorage.setItem('plexichat-connected-status', status);

    const result = await PlexiAPI.updatePresence(status, customStatus || null, customEmoji || null);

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

    localStorage.setItem('plexichat-connected-status', status);

    const result = await PlexiAPI.updatePresence(status);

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
        // Was a bare `navigator.clipboard.writeText(...)` followed by an
        // unconditional success toast: on a plain-http origin the write
        // rejects and the user was told it had worked.
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(String(currentUser.id), 'User ID copied!');
        } else {
            navigator.clipboard.writeText(String(currentUser.id));
        }
    }
}
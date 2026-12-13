/**
 * DM actions
 */

/**
 * Open a DM with a user
 * @param {string|number} userId - User ID
 * @param {string|number|null} [channelId] - Existing conversation id, when the
 *   caller already represents one (e.g. a DM-only sidebar row)
 * @returns {Promise<void>}
 */
export async function openDM(userId, channelId = null) {
    // Open personal notes for self
    if (userId === AppState.currentUser?.id || userId === String(AppState.currentUser?.id)) {
        await openPersonalNotes();
        return;
    }

    // A row that already represents a conversation carries its channel id.
    // Selecting it directly avoids a redundant POST /users/@me/channels --
    // which also fails for a conversation that still exists when the other
    // participant has since tightened their DM privacy settings.
    if (channelId !== null && channelId !== undefined && channelId !== '') {
        await window.selectChannel(channelId);
        return;
    }

    const result = await PlexiAPI.createDM(userId);
    if (result.error) {
        window.showToast('Failed to open DM: ' + result.error.message, 'error');
        return;
    }

    if (result.id) {
        // Register the conversation so the friends sidebar lists it without
        // waiting for a reload or an incoming message.
        const channels = Array.isArray(AppState.dmChannels) ? AppState.dmChannels : [];
        if (!channels.some(ch => String(ch?.id) === String(result.id))) {
            AppState.dmChannels = [...channels, result];
            if (typeof window.renderFriendsList === 'function') {
                window.renderFriendsList();
            }
        }
        // Use selectChannel for consistent UI and state
        await window.selectChannel(result.id);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { openPersonalNotes } from '../notes/index.js';
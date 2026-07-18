/**
 * DM actions
 */

/**
 * Open a DM with a user
 * @param {string|number} userId - User ID
 * @returns {Promise<void>}
 */
export async function openDM(userId) {
    // Open personal notes for self
    if (userId === AppState.currentUser?.id || userId === String(AppState.currentUser?.id)) {
        await openPersonalNotes();
        return;
    }

    const result = await PlexiAPI.createDM(userId);
    if (result.error) {
        showToast('Failed to open DM: ' + result.error.message, 'error');
        return;
    }

    if (result.id) {
        // Use selectChannel for consistent UI and state
        await selectChannel(result.id);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { openPersonalNotes } from '../notes/index.js';
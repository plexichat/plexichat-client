/**
 * Create a friend item for the friends list
 * @param {Object} rel - Relationship object
 * @returns {HTMLElement} Friend item element
 */
export function createFriendItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.dataset.userId = rel.user_id;
    // The whole row opens the DM; make it keyboard-operable, not just clickable.
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');

    // Use the username from the relationship data (already enriched by server)
    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const presenceStatus = safePresence(rel.presence?.status);
    const statusText = formatStatusText(presenceStatus, rel.presence?.custom_status);
    const initials = safeInitials(displayName);

    // Check if this is the current user (self-friend indicator)
    const isSelf = String(rel.user_id) === String(AppState.currentUser?.id);
    const selfIndicator = isSelf ? '<span class="self-indicator">(You)</span>' : '';
    const presenceIndicator = `<span class="presence-dot ${presenceStatus}"></span>`;

    item.innerHTML = `
        <div class="friend-avatar" style="background: ${safeAvatarColor(rel.user_id)}">
            <span class="avatar-initials">${initials}</span>
            ${presenceIndicator}
        </div>
        <div class="friend-info">
            <span class="friend-name">${safeHtmlText(displayName)}${selfIndicator}</span>
            <span class="friend-status">${safeHtmlText(statusText)}</span>
        </div>
        <div class="friend-buttons">
            ${isSelf ? '<button class="icon-btn dm-btn" title="Personal Notes" aria-label="Personal Notes"><i class="ph ph-pencil-simple"></i></button>' : '<button class="icon-btn dm-btn" title="Message" aria-label="Message"><i class="ph ph-chat-text"></i></button>'}
        </div>
    `;

    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);

    item.addEventListener('click', () => {
        if (isSelf) {
            openPersonalNotes();
        } else {
            openDM(rel.user_id);
        }
    });

    item.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        item.click();
    });

    item.querySelector('.dm-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (isSelf) {
            openPersonalNotes();
        } else {
            openDM(rel.user_id);
        }
    });

    item.addEventListener('contextmenu', (e) => showFriendContextMenu(e, rel));

    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }

    return item;
}

// Import dependencies (external modules are exposed as window globals)
import { formatStatusText } from '../events/index.js';
import { openPersonalNotes } from '../notes/index.js';
import { openDM } from '../actions/dm.js';
import { showFriendContextMenu } from '../context-menu.js';
import { loadUserInfo } from '../profile/index.js';
import { safeAvatarColor, safeHtmlText, safeInitials, safePresence } from './render-safety.js';
/**
 * Create a blocked user item element
 * @param {import('../types.js').Relationship} rel - Relationship object
 * @returns {HTMLElement} Blocked item element
 */
export function createBlockedItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.dataset.userId = rel.user_id;

    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);

    item.innerHTML = `
        <div class="friend-avatar" style="background: ${safeAvatarColor(rel.user_id)}"></div>
        <div class="friend-info">
            <span class="friend-name">${safeHtmlText(displayName)}</span>
            <span class="friend-status">Blocked</span>
        </div>
        <div class="friend-buttons">
            <button class="icon-btn unblock-btn" title="Unblock" aria-label="Unblock user"><i class="ph ph-lock-open"></i></button>
        </div>
    `;

    // Set avatar if available. Resolution, protocol allowlisting and quote
    // escaping are memoized so a re-render does not reparse the same URL.
    if (rel.avatar_url) {
        const resolved = safeAvatarUrl(rel.avatar_url, window.location.origin);
        if (resolved) {
            const avatarEl = item.querySelector('.friend-avatar');
            avatarEl.style.backgroundImage = `url("${resolved}")`;
            avatarEl.style.backgroundSize = 'cover';
        }
    }

    item.querySelector('.unblock-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        unblockUser(rel.user_id);
    });

    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }

    return item;
}

// Import dependencies (external modules are exposed as window globals)
import { unblockUser } from '../actions/blocking.js';
import { loadUserInfo } from '../profile/index.js';
import { safeAvatarColor, safeAvatarUrl, safeHtmlText } from './render-safety.js';
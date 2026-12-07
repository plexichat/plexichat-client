/**
 * Create a friend request item for incoming requests
 * @param {Object} rel - Relationship object
 * @returns {HTMLElement} Friend request item element
 */
export function createFriendRequestItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item friend-request';
    item.dataset.userId = rel.user_id;

    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const messageHtml = rel.message ? `<span class="friend-request-message">"${safeHtmlText(rel.message)}"</span>` : '';
    const initials = safeInitials(displayName);

    item.innerHTML = `
        <div class="friend-avatar" style="background: ${safeAvatarColor(rel.user_id)}">
            <span class="avatar-initials">${initials}</span>
        </div>
        <div class="friend-info">
            <span class="friend-name">${safeHtmlText(displayName)}</span>
            <span class="friend-status">Incoming friend request</span>
            ${messageHtml}
        </div>
        <div class="friend-actions">
            <button class="btn-accept" title="Accept" aria-label="Accept friend request from ${safeHtmlText(displayName)}"><i class="ph ph-check"></i></button>
            <button class="btn-decline" title="Decline" aria-label="Decline friend request from ${safeHtmlText(displayName)}"><i class="ph ph-x"></i></button>
        </div>
    `;

    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);

    const acceptBtn = item.querySelector('.btn-accept');
    let accepting = false;
    acceptBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (accepting) return; // Ignore repeat clicks while the accept is in flight
        accepting = true;
        acceptBtn.disabled = true;
        acceptBtn.setAttribute('aria-busy', 'true');
        try {
            await acceptFriendRequest(rel.user_id);
        } finally {
            accepting = false;
            acceptBtn.disabled = false;
            acceptBtn.removeAttribute('aria-busy');
        }
    });

    item.querySelector('.btn-decline').addEventListener('click', (e) => {
        e.stopPropagation();
        declineFriendRequest(rel.user_id);
    });

    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }

    return item;
}

/**
 * Create an outgoing friend request item
 * @param {Object} rel - Relationship object
 * @returns {HTMLElement} Outgoing request item element
 */
export function createOutgoingRequestItem(rel) {
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.dataset.userId = rel.user_id;

    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const initials = safeInitials(displayName);

    item.innerHTML = `
        <div class="friend-avatar" style="background: ${safeAvatarColor(rel.user_id)}">
            <span class="avatar-initials">${initials}</span>
        </div>
        <div class="friend-info">
            <span class="friend-name">${safeHtmlText(displayName)}</span>
            <span class="friend-status">Outgoing friend request</span>
        </div>
        <div class="friend-buttons">
            <button class="icon-btn cancel-btn" title="Cancel Request" aria-label="Cancel friend request to ${safeHtmlText(displayName)}"><i class="ph ph-x"></i></button>
        </div>
    `;

    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);

    item.querySelector('.cancel-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        cancelFriendRequest(rel.user_id);
    });

    // Only load additional user info if username is missing
    if (!rel.username) {
        loadUserInfo(rel.user_id, item);
    }

    return item;
}

// Import dependencies (external modules are exposed as window globals)
import { acceptFriendRequest, declineFriendRequest, cancelFriendRequest } from '../actions/requests.js';
import { loadUserInfo } from '../profile/index.js';
import { safeAvatarColor, safeHtmlText, safeInitials } from './render-safety.js';
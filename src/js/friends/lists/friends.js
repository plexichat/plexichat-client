import { isCustomStatusExpired } from '../../presence-expiry.js';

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
    // The row is the only trigger for its actions menu (Message / View
    // Profile / Remove Friend / Block / Report User). Advertise the popup and
    // expose the standard Shift+F10 / ContextMenu-key invocation so keyboard
    // and screen-reader users can reach those actions without a right-click.
    item.setAttribute('aria-haspopup', 'menu');

    // Use the username from the relationship data (already enriched by server)
    const displayName = rel.username || 'User ' + String(rel.user_id).slice(-4);
    const presenceStatus = safePresence(rel.presence?.status);
    // A cached presence may carry a custom status whose expiry passed while
    // this page was closed: never render it as if it were still current. The
    // emoji is part of the same status, so it expires with the text.
    const customStatusExpired = isCustomStatusExpired(rel.presence?.custom_status_expires_at);
    const customStatus = customStatusExpired ? null : rel.presence?.custom_status;
    const customEmoji = customStatusExpired ? null : rel.presence?.custom_emoji;
    const statusText = formatStatusText(presenceStatus, customStatus, customEmoji);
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

    // The avatar dot is otherwise an empty span; name it from the
    // allowlisted status so the row's accessible name carries presence state.
    setFriendPresenceDotAccessibleName(item.querySelector('.presence-dot'), presenceStatus);

    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.friend-avatar');
    loadAvatarByUserId(avatarEl, rel.user_id);

    item.addEventListener('click', () => {
        if (isSelf) {
            openPersonalNotes();
        } else {
            openDM(rel.user_id, rel.channel_id);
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
            openDM(rel.user_id, rel.channel_id);
        }
    });

    // ContextMenu / Shift+F10 reports clientX/clientY as 0,0 on a keyboard
    // invocation. Anchor the menu to the focused row instead of pinning it to
    // the viewport corner, matching the member and message context menus.
    item.addEventListener('keydown', (e) => {
        if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
        e.preventDefault();
        const rect = typeof item.getBoundingClientRect === 'function'
            ? item.getBoundingClientRect()
            : null;
        const x = rect ? rect.left + 16 : e.clientX;
        const y = rect ? rect.top + Math.min(rect.height, 20) : e.clientY;
        showFriendContextMenu({ clientX: x, clientY: y, preventDefault() {} }, rel);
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
import { setFriendPresenceDotAccessibleName } from './presence-dot-accessible-name.js';
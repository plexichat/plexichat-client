/**
 * Create a self-item for the friends list (for personal notes)
 * @returns {HTMLElement} Self item element
 */
export function createSelfItem() {
    const item = document.createElement('div');
    item.className = 'friend-item self-item';
    item.dataset.userId = AppState.currentUser?.id;
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');

    const displayName = AppState.currentUser?.username || 'You';
    const presenceStatus = 'online'; // Self is always online when viewing
    const presenceIndicator = `<span class="presence-dot ${presenceStatus}"></span>`;
    const initials = safeInitials(displayName);

    item.innerHTML = `
        <div class="friend-avatar" style="background: ${safeAvatarColor(AppState.currentUser?.id || 0)}">
            <span class="avatar-initials">${initials}</span>
            ${presenceIndicator}
        </div>
        <div class="friend-info">
            <span class="friend-name">${safeHtmlText(displayName)} <span class="self-indicator">(You)</span></span>
            <span class="friend-status">Personal Notes</span>
        </div>
        <div class="friend-buttons">
            <button class="icon-btn dm-btn" title="Personal Notes" aria-label="Personal Notes"><i class="ph ph-pencil-simple"></i></button>
        </div>
    `;

    // Name the dot so the self row's accessible name carries presence state.
    setFriendPresenceDotAccessibleName(item.querySelector('.presence-dot'), presenceStatus);

    // Try to load avatar by user ID
    if (AppState.currentUser?.id) {
        const avatarEl = item.querySelector('.friend-avatar');
        loadAvatarByUserId(avatarEl, AppState.currentUser.id);
    }

    item.addEventListener('click', () => openPersonalNotes());
    item.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        item.click();
    });
    item.querySelector('.dm-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openPersonalNotes();
    });

    return item;
}

// Import dependencies (external modules are exposed as window globals)
import { openPersonalNotes } from '../notes/index.js';
import { safeAvatarColor, safeHtmlText, safeInitials } from './render-safety.js';
import { setFriendPresenceDotAccessibleName } from './presence-dot-accessible-name.js';
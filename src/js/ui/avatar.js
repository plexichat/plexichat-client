/**
 * Plexichat UI Utilities - Avatar rendering
 */

import { getAvatarUrl, getServerIconUrl } from './media.js';

export function getAvatarColor(id) {
    const colors = window.PLEXICHAT_CAPABILITIES.avatars.default_colors;
    const index = parseInt(String(id).slice(-2), 16) % colors.length;
    return colors[index];
}

/**
 * Force refresh all avatar URLs by updating the cache bust value
 * Call this after uploading a new avatar
 */
export function refreshAvatarCache() {
    window.AVATAR_CACHE_BUST = Date.now();
}

/**
 * Get initials from a username (first 1-2 characters)
 */
export function getAvatarInitials(username) {
    if (!username) return '?';
    const name = username.trim();
    if (name.length === 0) return '?';
    // Return first 2 characters, or just 1 if username is 1 char
    return name.substring(0, Math.min(2, name.length)).toUpperCase();
}

/**
 * Render avatar with image or initials fallback
 * Always tries to load avatar by user ID, falls back to initials on error
 */
export function renderAvatar(element, user, showInitials = true) {
    if (!element || !user) return;

    const userId = user.id || user.user_id;
    const username = user.username || user.display_name || 'User';
    const initials = getAvatarInitials(username);

    // Clear element
    element.textContent = '';
    element.style.backgroundImage = 'none';
    element.style.background = getAvatarColor(userId);

    // Add initials as fallback (always present, hidden when image loads)
    if (showInitials) {
        const initialsEl = document.createElement('span');
        initialsEl.className = 'avatar-initials';
        initialsEl.textContent = initials;
        element.appendChild(initialsEl);
    }

    // Try to load avatar image
    if (userId) {
        const avatarUrl = getAvatarUrl(userId);
        const img = new Image();
        img.onload = () => {
            element.style.backgroundImage = `url(${avatarUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
            // Hide initials when image loads
            const initEl = element.querySelector('.avatar-initials');
            if (initEl) initEl.style.display = 'none';
        };
        // On error, initials remain visible (already set)
        img.src = avatarUrl;
    }
}

/**
 * Render avatar with initials for profile modal (larger size)
 */
export function renderProfileAvatar(element, user) {
    renderAvatar(element, user, true);
}

/**
 * Load avatar by user ID into an element
 * Shows initials as fallback if avatar doesn't exist
 * Supports both background-image (div) and src (img)
 */
const _avatarLoadCache = new Map(); // Cache for loaded avatar URLs to avoid flickering/re-loading

export function loadAvatarByUserId(element, userId, cacheBust = null) {
    if (!element || !userId) return;

    const avatarUrl = getAvatarUrl(userId, cacheBust);
    if (!avatarUrl) return;

    // Check cache first - if already loaded, apply immediately
    if (_avatarLoadCache.has(avatarUrl)) {
        const isImg = element.tagName.toLowerCase() === 'img';
        if (isImg) {
            element.src = avatarUrl;
        } else {
            element.style.backgroundImage = `url(${avatarUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
        }
        const initEl = element.querySelector('.avatar-initials');
        if (initEl) initEl.style.display = 'none';
        return;
    }

    const isImg = element.tagName.toLowerCase() === 'img';

    const img = new Image();
    img.crossOrigin = 'anonymous'; // Enable CORS to prevent OpaqueResponseBlocking
    img.onload = () => {
        _avatarLoadCache.set(avatarUrl, true);
        if (isImg) {
            element.src = avatarUrl;
        } else {
            element.style.backgroundImage = `url(${avatarUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
        }
        // Hide initials when image loads
        const initEl = element.querySelector('.avatar-initials');
        if (initEl) initEl.style.display = 'none';
    };
    // On error, initials remain visible (already set in HTML)
    img.src = avatarUrl;
}

/**
 * Load server icon by server ID into an element
 * Supports both background-image (div) and src (img)
 */
export function loadServerIconByServerId(element, serverId, cacheBust = null) {
    if (!element || !serverId) return;

    const iconUrl = getServerIconUrl(serverId, cacheBust);
    if (!iconUrl) return;

    const isImg = element.tagName.toLowerCase() === 'img';

    const img = new Image();
    img.crossOrigin = 'anonymous'; // Enable CORS to prevent OpaqueResponseBlocking
    img.onload = () => {
        if (isImg) {
            element.src = iconUrl;
        } else {
            element.style.backgroundImage = `url(${iconUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
            element.textContent = '';
        }
    };
    img.src = iconUrl;
}

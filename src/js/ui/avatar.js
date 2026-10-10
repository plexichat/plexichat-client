/**
 * Plexichat UI Utilities - Avatar rendering
 */

import { getAvatarUrl, getServerIconUrl } from './media.js';

// Only these colour syntaxes may ever reach a `style="background: ..."`
// attribute. Callers interpolate getAvatarColor() straight into inline
// styles, and the list it indexes comes from
// window.PLEXICHAT_CAPABILITIES.avatars.default_colors, which is a
// server-supplied object that ui/capabilities.js replaces wholesale. A
// double quote or a "}" in one of those strings would break out of the
// attribute. This mirrors sanitize.js#sanitizeCssColor's allowlist.
const SAFE_CSS_COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+\s*[, ]\s*[\d.]+\s*[, ]\s*[\d.]+\s*[,/]?\s*[\d.%]*\s*\)|hsla?\(\s*[\d.]+(?:deg)?\s*[, ]\s*[\d.]+%?\s*[, ]\s*[\d.]+%?\s*[,/]?\s*[\d.%]*\s*\)|oklch\(\s*[\d.]+%?\s+[\d.]+\s+[\d.]+deg\s*\))$/;
const DEFAULT_AVATAR_COLOR = '#4a5568';

export function getAvatarColor(seed) {
    const caps = window.PLEXICHAT_CAPABILITIES || {};
    const avatars = caps.avatars || {};
    let colors = avatars.default_colors;
    // Guard the shape as well as each entry: a non-array (or a missing list)
    // previously produced the literal string "undefined" as the CSS value.
    if (!Array.isArray(colors) || colors.length === 0) {
        colors = [DEFAULT_AVATAR_COLOR];
    }
    // Must match src/core/avatars/manager/defaults.py:_djb2 so the client
    // placeholder colour equals the server-rendered default SVG colour.
    const bytes = new TextEncoder().encode(String(seed).trim().toLowerCase());
    let h = 5381;
    for (let i = 0; i < bytes.length; i++) {
        h = ((h << 5) + h + bytes[i]) >>> 0;
    }
    const chosen = colors[h % colors.length];
    const value = String(chosen ?? '').trim();
    return SAFE_CSS_COLOR.test(value) ? value : DEFAULT_AVATAR_COLOR;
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
    // Strip everything that is not a letter, digit or combining mark before
    // slicing. The result is interpolated into innerHTML at several call
    // sites, so this is a display string, not markup: reducing it to
    // harmless code points here means callers do not each have to remember
    // to escape it. Also collapses whitespace so a name that starts with a
    // space does not render as an empty-looking avatar.
    const name = String(username).trim().replace(/[^\p{L}\p{N}\p{M}]+/gu, '');
    if (name.length === 0) return '?';
    // Return first 2 characters, or just 1 if username is 1 char
    return Array.from(name).slice(0, 2).join('').toUpperCase();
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
    // Use the username as the colour seed to match the server-rendered
    // default SVG (which keys its colour off the username, falling back to
    // the user id only when no username is available).
    const colorSeed = username && username !== 'User' ? username : userId;
    element.style.background = getAvatarColor(colorSeed);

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
    window.renderAvatar(element, user, true);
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

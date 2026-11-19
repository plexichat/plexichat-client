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

// Member lists and message rows derive an avatar colour and initials once per
// visible item on every render (including virtual-list scroll passes). Both
// derivations are pure for a given input, but the djb2 hash/text-encoder and
// the unicode strip+slice were recomputed on every pass. These bounded LRUs
// cache only the *validated* result: the CSS allowlist and the non-markup
// character filter still execute on every miss, so neither guard is bypassed.
// Keys include every relevant input (normalised seed + the exact palette for
// colours, raw username for initials), so a server capability change can
// never leave a stale colour in the DOM.
export const AVATAR_COLOR_CACHE_CAP = 512;
export const avatarColorCache = new Map();
export const AVATAR_INITIALS_CACHE_CAP = 512;
export const avatarInitialsCache = new Map();

function _memoDerive(cache, cap, key, compute) {
    const cached = cache.get(key);
    if (cached !== undefined) {
        // Refresh LRU recency so hot avatars survive eviction.
        cache.delete(key);
        cache.set(key, cached);
        return cached;
    }
    const value = compute();
    if (cache.size >= cap) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, value);
    return value;
}

function _paletteSignature(colors) {
    if (!Array.isArray(colors) || colors.length === 0) {
        return `0\u0000${DEFAULT_AVATAR_COLOR}`;
    }
    return `${colors.length}\u0000${colors.map((c) => String(c ?? '')).join('\u0000')}`;
}

export function getAvatarColor(seed) {
    const caps = window.PLEXICHAT_CAPABILITIES || {};
    const avatars = caps.avatars || {};
    let colors = avatars.default_colors;
    // Guard the shape as well as each entry: a non-array (or a missing list)
    // previously produced the literal string "undefined" as the CSS value.
    if (!Array.isArray(colors) || colors.length === 0) {
        colors = [DEFAULT_AVATAR_COLOR];
    }
    const normalized = String(seed).trim().toLowerCase();
    const key = `${_paletteSignature(colors)}\u0000${normalized}`;
    return _memoDerive(avatarColorCache, AVATAR_COLOR_CACHE_CAP, key, () => {
        // Must match src/core/avatars/manager/defaults.py:_djb2 so the client
        // placeholder colour equals the server-rendered default SVG colour.
        const bytes = new TextEncoder().encode(normalized);
        let h = 5381;
        for (let i = 0; i < bytes.length; i++) {
            h = ((h << 5) + h + bytes[i]) >>> 0;
        }
        const chosen = colors[h % colors.length];
        const value = String(chosen ?? '').trim();
        return SAFE_CSS_COLOR.test(value) ? value : DEFAULT_AVATAR_COLOR;
    });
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
    const key = String(username);
    return _memoDerive(avatarInitialsCache, AVATAR_INITIALS_CACHE_CAP, key, () => {
        // Strip everything that is not a letter, digit or combining mark before
        // slicing. The result is interpolated into innerHTML at several call
        // sites, so this is a display string, not markup: reducing it to
        // harmless code points here means callers do not each have to remember
        // to escape it. Also collapses whitespace so a name that starts with a
        // space does not render as an empty-looking avatar.
        const name = key.trim().replace(/[^\p{L}\p{N}\p{M}]+/gu, '');
        if (name.length === 0) return '?';
        // Return first 2 characters, or just 1 if username is 1 char
        return Array.from(name).slice(0, 2).join('').toUpperCase();
    });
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
// `loadAvatarByUserId` runs for every avatar in every message/member render.
// Keys are full avatar URLs, which include a per-load cache-bust value and an
// untrusted id, so the set of keys grows with every distinct peer and every
// avatar refresh. The old unbounded Map was a slow client-side memory leak (a
// flood of messages from distinct authors, or a hostile server list, could grow
// it without limit). Bound it with the same LRU policy used by the colour and
// initials memos above: a hit only means "image is already loadable", so
// evicting the oldest entries can only cost one redundant image load.
export const AVATAR_LOAD_CACHE_CAP = 512;
export const avatarLoadCache = new Map();

export function loadAvatarByUserId(element, userId, cacheBust = null) {
    if (!element || !userId) return;

    const avatarUrl = getAvatarUrl(userId, cacheBust);
    if (!avatarUrl) return;

    // Check cache first - if already loaded, apply immediately. Refresh LRU
    // recency so frequently re-rendered avatars are not the ones evicted.
    if (avatarLoadCache.has(avatarUrl)) {
        _memoDerive(avatarLoadCache, AVATAR_LOAD_CACHE_CAP, avatarUrl, () => true);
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
        _memoDerive(avatarLoadCache, AVATAR_LOAD_CACHE_CAP, avatarUrl, () => true);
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

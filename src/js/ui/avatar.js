/**
 * Plexichat UI Utilities - Avatar rendering
 */

import { getAvatarUrl, getServerIconUrl } from './media.js';
import { sanitizeUrl } from './sanitize.js';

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

// `getAvatarColor` is called once per visible avatar on every render (message
// rows, member rows, scroll passes). Its cache key embeds `_paletteSignature`,
// which used to run a full `map` + `join` over the palette on *every* call --
// including the overwhelmingly common cache hit. The palette lives on
// `window.PLEXICHAT_CAPABILITIES` and ui/capabilities.js replaces that object
// (and its array) wholesale on a refresh; it never mutates the array in place.
// Memoizing the signature by array identity therefore skips that work without
// ever serving a stale colour: a capability refresh supplies a new array and
// produces a fresh signature, and the CSS allowlist still runs on each miss.
// Store the length alongside the signature as a defensive guard against an
// in-place length change. A WeakMap keeps these per-palette entries collectable.
const paletteSignatureCache = new WeakMap();

function _paletteSignature(colors) {
    if (!Array.isArray(colors) || colors.length === 0) {
        return `0\u0000${DEFAULT_AVATAR_COLOR}`;
    }
    const cached = paletteSignatureCache.get(colors);
    if (cached && cached.length === colors.length) return cached.signature;
    const signature = `${colors.length}\u0000${colors.map((c) => String(c ?? '')).join('\u0000')}`;
    paletteSignatureCache.set(colors, { length: colors.length, signature });
    return signature;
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

    // Try to load avatar image. Route through the shared safety gate + dedup
    // so repeated renders of the same peer share one network request.
    if (userId) {
        const url = safeImageUrl(getAvatarUrl(userId));
        if (url) loadAvatarImage(element, url);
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

// The "already loaded" LRU above does nothing for the window *between* the
// first render and the image settling: a dozen message rows or member-list
// scroll passes for the same peer each construct their own Image() and fire
// their own request. Track the single in-flight Image per full URL so those
// callers share one load. The map is bounded too, so a flood of distinct URLs
// whose loads never settle cannot grow it without limit (a settled load is
// removed immediately; the cap only guards the pathological stalled case).
export const AVATAR_INFLIGHT_CACHE_CAP = AVATAR_LOAD_CACHE_CAP;
export const avatarInflightLoads = new Map();

// A failed load (404 for a peer with no avatar, or an offline blip) is just as
// stable a fact as a successful one, but the loaded LRU above only records
// successes. Without a negative result, *every* render of *every* element for
// an avatar-less peer constructs a fresh Image() and re-fires the request --
// measured at 100 Image() constructions for 100 renders of the same user.
// Cache the miss in its own bounded LRU keyed by the identical full URL, so a
// successful/unknown peer is unaffected and a cache-bust (avatar upload) or
// account switch produces a fresh probe. The URL includes the encoded id, so
// one user's miss can never suppress another user's load.
export const AVATAR_MISSING_CACHE_CAP = AVATAR_LOAD_CACHE_CAP;
export const avatarMissingCache = new Map();

// Bumped on an account switch. An in-flight callback captures the epoch at
// creation time and refuses to apply itself once the identity changed, so a
// load started for user A can never paint their avatar onto user B's element
// or repopulate the cache after revocation.
let avatarCacheEpoch = 0;

/**
 * Revoke every avatar / server-icon image cache. Wired into the account-switch
 * seam (app/lifecycle.js#clearInMemoryUserState) so a new account never
 * inherits the previous account's loaded or in-flight images.
 */
export function revokeAvatarCaches() {
    avatarCacheEpoch += 1;
    for (const entry of avatarInflightLoads.values()) {
        try {
            entry.img.onload = null;
            entry.img.onerror = null;
        } catch { /* image already settled */ }
    }
    avatarInflightLoads.clear();
    avatarLoadCache.clear();
    avatarMissingCache.clear();
    avatarColorCache.clear();
    avatarInitialsCache.clear();
}
// Session teardown (api/core.js#clearSessionState) is an authorization
// withdrawal too: a loaded avatar must not outlive the session that fetched
// it. Register the same seam the account-switch reconciliation uses so core.js
// can revoke these caches without importing this UI module (import cycle).
if (typeof window !== 'undefined') window.revokeAvatarCaches = revokeAvatarCaches;

/**
 * Run a generated media URL through the client's shared safety gate before it
 * is ever handed to an Image() or used as a cache key. The gate rejects raw
 * control characters (which the URL parser would otherwise strip to smuggle a
 * scheme) and anything that is not plain http(s); the normalized absolute URL
 * it returns is used identically as the cache key and as `img.src`, so the two
 * can never disagree. Returns null for an unsafe value.
 */
function safeImageUrl(url) {
    return sanitizeUrl(url, ['http:', 'https:']) || null;
}

function _boundInflight(url, entry) {
    avatarInflightLoads.set(url, entry);
    if (avatarInflightLoads.size > AVATAR_INFLIGHT_CACHE_CAP) {
        const oldest = avatarInflightLoads.keys().next().value;
        if (oldest !== undefined && oldest !== url) avatarInflightLoads.delete(oldest);
    }
}

/**
 * Dedupe an image load by its full (safety-checked) URL. Multiple callers can
 * register their own `apply(loaded)` waiter for the same URL; only the first
 * constructs an Image(). Revocation on account switch detaches every waiter.
 */
function loadImageDeduped(url, apply, recordLoaded = true) {
    let entry = avatarInflightLoads.get(url);
    const isNew = !entry;
    if (isNew) {
        entry = {
            img: new Image(),
            waiters: new Set(),
            epoch: avatarCacheEpoch,
            settled: false,
        };
        _boundInflight(url, entry);
        entry.img.crossOrigin = 'anonymous'; // Enable CORS to avoid OpaqueResponseBlocking
        const finish = (loaded) => {
            if (entry.settled) return;
            entry.settled = true;
            if (avatarInflightLoads.get(url) === entry) avatarInflightLoads.delete(url);
            if (entry.epoch !== avatarCacheEpoch) return; // revoked by account switch
            if (loaded && recordLoaded) {
                _memoDerive(avatarLoadCache, AVATAR_LOAD_CACHE_CAP, url, () => true);
            } else if (!loaded && recordLoaded) {
                // Remember the miss so later renders of this URL skip the
                // Image()/network round-trip entirely (initials stay visible).
                _memoDerive(avatarMissingCache, AVATAR_MISSING_CACHE_CAP, url, () => true);
            }
            for (const waiter of entry.waiters) {
                try { waiter(loaded); } catch { /* keep the other waiters alive */ }
            }
            entry.waiters.clear();
        };
        entry.img.onload = () => finish(true);
        entry.img.onerror = () => finish(false);
    }
    // Register before assigning `src`: a synchronous test/loader can fire
    // onload from the setter, and the waiter must already be attached.
    if (entry.epoch === avatarCacheEpoch && !entry.settled) entry.waiters.add(apply);
    if (isNew) {
        try { entry.img.src = url; } catch { /* initials stay visible */ }
    }
    return entry.img;
}

function _applyAvatarToElement(element, url, loaded) {
    if (!loaded) return; // initials remain visible (already set by the caller)
    const isImg = element.tagName && element.tagName.toLowerCase() === 'img';
    if (isImg) {
        element.src = url;
    } else {
        element.style.backgroundImage = `url(${url})`;
        element.style.backgroundSize = 'cover';
        element.style.backgroundPosition = 'center';
    }
    const initEl = element.querySelector('.avatar-initials');
    if (initEl) initEl.style.display = 'none';
}

function loadAvatarImage(element, url) {
    if (avatarMissingCache.has(url)) {
        _memoDerive(avatarMissingCache, AVATAR_MISSING_CACHE_CAP, url, () => true);
        return; // a previous probe already established this URL has no image
    }
    if (avatarLoadCache.has(url)) {
        _memoDerive(avatarLoadCache, AVATAR_LOAD_CACHE_CAP, url, () => true);
        _applyAvatarToElement(element, url, true);
        return;
    }
    loadImageDeduped(url, (loaded) => _applyAvatarToElement(element, url, loaded));
}

export function loadAvatarByUserId(element, userId, cacheBust = null) {
    if (!element || !userId) return;

    const url = safeImageUrl(getAvatarUrl(userId, cacheBust));
    if (!url) return;

    loadAvatarImage(element, url);
}

/**
 * Load server icon by server ID into an element
 * Supports both background-image (div) and src (img)
 */
export function loadServerIconByServerId(element, serverId, cacheBust = null) {
    if (!element || !serverId) return;

    const url = safeImageUrl(getServerIconUrl(serverId, cacheBust));
    if (!url) return;

    const apply = (loaded) => {
        if (!loaded) return;
        const isImg = element.tagName && element.tagName.toLowerCase() === 'img';
        if (isImg) {
            element.src = url;
        } else {
            element.style.backgroundImage = `url(${url})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
            element.textContent = '';
        }
    };

    if (avatarMissingCache.has(url)) {
        _memoDerive(avatarMissingCache, AVATAR_MISSING_CACHE_CAP, url, () => true);
        return; // server icon already probed as missing
    }
    if (avatarLoadCache.has(url)) {
        _memoDerive(avatarLoadCache, AVATAR_LOAD_CACHE_CAP, url, () => true);
        apply(true);
        return;
    }
    loadImageDeduped(url, apply);
}

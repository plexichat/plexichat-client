/**
 * Plexichat UI Utilities - Media / avatar URL helpers
 */

/**
 * Bounded LRU for the pure URL construction below.
 *
 * `getAvatarUrl()` / `getServerIconUrl()` run for every avatar in every
 * message, member, server and notification render (including virtual-list
 * scroll passes). Each call re-reads the API base, strips a trailing slash and
 * re-encodes the untrusted id / cache-bust value, even when nothing about the
 * target changed. The derivation is pure for a given set of inputs, so it is
 * memoized here.
 *
 * SECURITY: the memo stores only an already-built URL string. The key carries
 * every input that can affect the result — value kind, API base, id and the
 * effective cache-bust value — length-prefixed so two distinct inputs can never
 * collide. A server switch (new base) or an avatar upload (`AVATAR_CACHE_BUST`)
 * therefore always misses and rebuilds; no stale or cross-user URL can leak.
 * `encodeUrlPiece` is still called in full on every miss, so memoization never
 * bypasses the path/query injection guard. Untrusted ids longer than the key
 * budget are still encoded correctly, just never retained.
 */
export const MEDIA_URL_MEMO_CAP = 256;
/** Total key length above which a URL is built but not cached (memory bound). */
export const MEDIA_URL_MEMO_MAX_KEY_LENGTH = 256;
const mediaUrlMemo = new Map();
export const mediaUrlMemoStats = { hits: 0, misses: 0 };

/** Drop every memoized URL (maintenance / memory-pressure escape hatch). */
export function clearMediaUrlMemo() {
    mediaUrlMemo.clear();
}

/** Reset hit/miss counters (perf regression tests). */
export function resetMediaUrlMemoStats() {
    mediaUrlMemoStats.hits = 0;
    mediaUrlMemoStats.misses = 0;
}

/** Current number of memoized entries, exposed for bounded-cache regression tests. */
export function mediaUrlMemoSize() {
    return mediaUrlMemo.size;
}

/** Collision-free key from every input part (length-prefixed encoding). */
function _memoUrl(kind, parts, compute) {
    const total = parts.reduce((n, part) => n + part.length, 0);
    if (kind.length + total > MEDIA_URL_MEMO_MAX_KEY_LENGTH) {
        // Still do the work in full; just do not pin a hostile long key.
        mediaUrlMemoStats.misses += 1;
        return compute();
    }
    const key = `${kind}\u0000${parts.map((part) => `${part.length}:${part}`).join('\u0000')}`;
    const hit = mediaUrlMemo.get(key);
    if (hit !== undefined) {
        mediaUrlMemoStats.hits += 1;
        // Refresh recency without touching the (immutable) cached URL.
        mediaUrlMemo.delete(key);
        mediaUrlMemo.set(key, hit);
        return hit;
    }
    mediaUrlMemoStats.misses += 1;
    const url = compute();
    if (mediaUrlMemo.size >= MEDIA_URL_MEMO_CAP) {
        const oldest = mediaUrlMemo.keys().next().value;
        if (oldest !== undefined) mediaUrlMemo.delete(oldest);
    }
    mediaUrlMemo.set(key, url);
    return url;
}

/**
 * Encode one untrusted value for use as a single URL path segment or query
 * value. User/server ids and cache-bust values reach these helpers from API
 * responses, gateway payloads and storage. Without encoding, an id such as
 * `1/../../admin?x=1#y` turns an avatar request into a same-origin GET to an
 * arbitrary endpoint (with the user's cookies), and a cache-bust value
 * containing `&`/`#` can inject extra query parameters or a fragment. Both are
 * reduced to one opaque segment/value here so the URL target cannot be
 * reshaped by the data it is built from.
 *
 * @param {*} value
 * @returns {string}
 */
function encodeUrlPiece(value) {
    return encodeURIComponent(String(value ?? ''));
}

/**
 * Add auth token to media URLs and ensure absolute URL for API endpoints
 */
export function getAuthenticatedMediaUrl(url) {
    if (!url) return url;

    // If it's a relative API URL, make it absolute using the API base URL
    if (url.startsWith('/api/v1/')) {
        const baseUrl = (window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '').replace(/\/$/, '');
        // baseUrl already ends with /api/v1, so remove that prefix from url
        const endpoint = url.replace('/api/v1', '');
        url = baseUrl + endpoint;
    }

    // SECURITY: Do NOT add token to URL query parameters
    // Tokens in URLs are leaked via Referer headers, browser history, and server logs.
    // Use Authorization header with fetch/Blob URLs instead.

    return url;
}

/**
 * Un-memoized avatar URL derivation. Exported so tests can pin byte-for-byte
 * parity with the memoized path (the "before" cost) and so the perf regression
 * can count the encoding work that the memo removes on warm calls.
 */
export function buildAvatarUrlUncached(userId, base, cacheBust) {
    let url = `${base}/avatars/users/${encodeUrlPiece(userId)}`;
    if (cacheBust) url += `?v=${encodeUrlPiece(cacheBust)}`;
    return url;
}

/**
 * Un-memoized server-icon URL derivation (see buildAvatarUrlUncached).
 */
export function buildServerIconUrlUncached(serverId, base, cacheBust) {
    let url = `${base}/avatars/servers/${encodeUrlPiece(serverId)}`;
    if (cacheBust) url += `?v=${encodeUrlPiece(cacheBust)}`;
    return url;
}

/**
 * Get avatar URL by user ID
 * Avatars are stored in DB and served at /api/v1/avatars/users/{user_id}
 */
export function getAvatarUrl(userId, cacheBust = null) {
    if (!userId) return null;
    const baseUrl = (window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '').replace(/\/$/, '');

    // Only use cache bust if explicitly provided or globally set (e.g. after upload)
    // We do NOT default to Date.now() to allow browser caching across reloads
    const v = cacheBust || window.AVATAR_CACHE_BUST || '';
    return _memoUrl('avatar', [baseUrl, String(userId), String(v)],
        () => buildAvatarUrlUncached(userId, baseUrl, v));
}

/**
 * Get server icon URL by server ID
 * Server icons are stored in DB and served at /api/v1/avatars/servers/{server_id}
 */
export function getServerIconUrl(serverId, cacheBust = null) {
    if (!serverId) return null;
    const baseUrl = (window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '').replace(/\/$/, '');

    const v = cacheBust || window.AVATAR_CACHE_BUST || '';
    return _memoUrl('icon', [baseUrl, String(serverId), String(v)],
        () => buildServerIconUrlUncached(serverId, baseUrl, v));
}

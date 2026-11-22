/**
 * Plexichat UI Utilities - Media / avatar URL helpers
 */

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
 * Get avatar URL by user ID
 * Avatars are stored in DB and served at /api/v1/avatars/users/{user_id}
 */
export function getAvatarUrl(userId, cacheBust = null) {
    if (!userId) return null;
    const baseUrl = window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '';
    let url = `${baseUrl.replace(/\/$/, '')}/avatars/users/${encodeUrlPiece(userId)}`;

    // Only use cache bust if explicitly provided or globally set (e.g. after upload)
    // We do NOT default to Date.now() to allow browser caching across reloads
    const v = cacheBust || window.AVATAR_CACHE_BUST;
    if (v) {
        url += `?v=${encodeUrlPiece(v)}`;
    }

    return url;
}

/**
 * Get server icon URL by server ID
 * Server icons are stored in DB and served at /api/v1/avatars/servers/{server_id}
 */
export function getServerIconUrl(serverId, cacheBust = null) {
    if (!serverId) return null;
    const baseUrl = window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '';
    let url = `${baseUrl.replace(/\/$/, '')}/avatars/servers/${encodeUrlPiece(serverId)}`;

    const v = cacheBust || window.AVATAR_CACHE_BUST;
    if (v) {
        url += `?v=${encodeUrlPiece(v)}`;
    }

    return url;
}

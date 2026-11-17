/**
 * Shared URL guard for PlexiStash media sinks.
 *
 * Redeemed media URLs arrive from the API layer and are attached directly to
 * DOM sinks: `<img>/<video>/<audio>/<embed>.src` in previews/thumbnails and the
 * download `<a>.href` in the workspace. Only http(s) URLs (absolute or resolved
 * against the app origin) may reach those sinks. Rejecting `javascript:`,
 * `data:`, `vbscript:` and other schemes keeps an attacker-influenced API
 * response from turning a preview or a download click into script execution in
 * the application origin.
 */

const FALLBACK_ORIGIN = 'https://localhost.invalid';

/**
 * Resolve an app origin without throwing on policy-blocked `window.location`.
 * @returns {string} an http(s) origin to use as the URL base
 */
function safeBaseOrigin() {
    try {
        const current = typeof window !== 'undefined' ? String(window.location?.origin || '') : '';
        return /^https?:\/\//i.test(current) ? current : FALLBACK_ORIGIN;
    } catch {
        return FALLBACK_ORIGIN;
    }
}

/**
 * Return a safe, absolute http(s) URL for `value`, or null when the value is
 * missing, malformed, or uses a non-http(s) scheme.
 *
 * @param {*} value
 * @returns {string|null}
 */
export function safeMediaUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    let url;
    try {
        url = new URL(value, safeBaseOrigin());
    } catch {
        return null;
    }
    if (!/^https?:$/i.test(url.protocol)) return null;
    return url.href;
}

/**
 * Guard for user-avatar `<img>.src` values. Accepts safe http(s) URLs and only
 * raster `data:image` payloads; SVG (which can carry active content) and all
 * other data URLs are rejected.
 *
 * @param {*} value
 * @returns {string|null}
 */
export function safeAvatarUrl(value) {
    const http = safeMediaUrl(value);
    if (http) return http;
    if (typeof value !== 'string') return null;
    return /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,[a-z0-9+/]+={0,2}$/i.test(value)
        ? value
        : null;
}

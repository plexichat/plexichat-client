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
 * Reject the obfuscated authority forms that the URL parser would otherwise
 * silently normalize before `new URL()` sees the value.
 *
 * The WHATWG parser strips ASCII tab/LF/CR (and other C0 controls) from a URL
 * *before* resolving it, so `"/\t/evil.example/x.png"` looks like a harmless
 * root-relative path here yet resolves to the off-site authority
 * `"//evil.example/x.png"`. For special (http/https) URLs a backslash is also
 * treated as a slash, making `"/\evil.example"`, `"\/evil.example"` and
 * `"\\evil.example"` the same authority form, and a literal `"//host"` is an
 * authority directly. None of them may reach an `<img>/<video>/<audio>.src` or
 * a download `<a>.href`. Every sibling gate (ui/sanitize.js,
 * suite/shared/url-guard.js, api/url-safety.js, join.js, modules/messages/*)
 * refuses these shapes; keep this gate consistent with them. Char-code checks
 * avoid a `no-control-regex` lint failure and keep the behaviour uniform.
 *
 * @param {string} raw already-trimmed candidate
 * @returns {boolean} false when the value is an obfuscated authority
 */
function hasObfuscatedAuthority(raw) {
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f) return true;
    }
    return /^[\\/]{2}/.test(raw);
}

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
    const raw = value.trim();
    if (hasObfuscatedAuthority(raw)) return null;
    let url;
    try {
        url = new URL(raw, safeBaseOrigin());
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

/**
 * Shared URL guard for suite navigation and media sinks.
 *
 * Card deep links, signed thumbnails and avatar URLs ultimately originate from
 * API responses and route parameters. Assigning such a value straight to
 * `anchor.href`, `media.src` or a CSS `url()` is dangerous when the value is
 * `javascript:`, `data:` (an SVG/HTML payload), `file:`, or carries control
 * characters. This guard performs a single, dependency-light validation before
 * any of those sinks. It deliberately does not rewrite the value: callers keep
 * assigning the original string (e.g. a root-relative signed path), they simply
 * refuse unsafe ones.
 */

const WEB_SCHEMES = ['http:', 'https:'];
const MEDIA_SCHEMES = ['http:', 'https:', 'blob:'];

/**
 * @param {unknown} value candidate URL
 * @param {{allowBlob?: boolean}} [options] allow blob: URLs (local object URLs)
 * @returns {boolean} true only for a safe http(s) (and optionally blob:) URL
 */
export function isSafeWebUrl(value, { allowBlob = false } = {}) {
    if (value == null || value === '') return false;
    const raw = String(value).trim();
    if (!raw) return false;
    // Control characters (notably CR/LF/NUL) have no place in a URL and are a
    // classic way to smuggle a second header/attribute past a naive parser.
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f) return false;
    }
    let parsed;
    try {
        const current = typeof window !== 'undefined' && window.location
            ? String(window.location.origin || '')
            : '';
        // Some DOM shims report the literal string "null"; never use that as a
        // base URL or every value would be rejected.
        const origin = /^https?:\/\//i.test(current) ? current : 'https://localhost';
        parsed = new URL(raw, origin);
    } catch {
        return false;
    }
    const schemes = allowBlob ? MEDIA_SCHEMES : WEB_SCHEMES;
    return schemes.includes(parsed.protocol);
}

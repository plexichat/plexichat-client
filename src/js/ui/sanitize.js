/**
 * Plexichat UI Utilities - Sanitization / escaping helpers
 */

/**
 * Escape a string for safe interpolation into HTML text content OR
 * double/single-quoted attribute values.
 *
 * SECURITY: the previous implementation used the
 * ``textContent -> innerHTML`` trick, which escapes ``& < >`` but NOT
 * quotes. Any escaped value interpolated into a quoted attribute
 * (``src="${escapeHtml(url)}"``, ``href="..."``, ...) could break out of
 * the attribute with an injected ``"`` and inject event-handler
 * attributes (stored XSS). Quotes are now escaped as well; in text
 * contexts the entities decode back to the literal quote characters so
 * rendering is unchanged.
 */
export function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function escapeAttribute(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function escapeCssSelector(value) {
    const rawValue = String(value ?? '');
    if (window.CSS?.escape) {
        return window.CSS.escape(rawValue);
    }
    return rawValue.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
}

export function sanitizeUrl(value, allowedSchemes = ['http:', 'https:', 'blob:']) {
    if (!value) return '';
    const trimmed = String(value).trim();
    if (!trimmed) return '';

    // The WHATWG URL parser strips ASCII control characters before it resolves
    // a URL. A payload such as "/\t/evil.example/x.png" therefore parses as the
    // off-site authority "//evil.example/x.png" even though it starts with a
    // single "/" and looks like a safe relative path to every caller that
    // pre-checks the leading separator. Reject raw control characters *before*
    // parsing so the scheme allow-list below is applied to the URL the caller
    // actually supplied, not to a parser-normalized lookalike. This mirrors the
    // rule in api/url-safety.js and in the message media/renderer URL gates.
    for (let i = 0; i < trimmed.length; i += 1) {
        const code = trimmed.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return '';
    }

    // M7: ``data:`` is deliberately NOT in the default allowlist. A
    // ``data:text/html,<svg onload=...>`` URL interpolated into an
    // attribute (markdown links, sticker/emoji pickers, avatars) is a
    // stored-XSS vector, and the server's sticker/emoji allowlists reject
    // it anyway. ``blob:`` stays: local object-URL previews (attachment
    // pickers) and downloaded-media URLs rely on it.
    try {
        const url = new URL(trimmed, window.location.origin);
        return allowedSchemes.includes(url.protocol) ? url.toString() : '';
    } catch {
        return '';
    }
}

export function sanitizeCssColor(value, fallback = '#6b7280') {
    const color = String(value ?? '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    if (/^rgba?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^hsla?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^[a-zA-Z-]+$/.test(color)) return color;
    return fallback;
}

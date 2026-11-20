/**
 * Plexichat UI Utilities - Sanitization / escaping helpers
 */

/**
 * Bounded memo for the two pure escaping primitives below.
 *
 * `escapeHtml` / `escapeAttribute` run on nearly every field of every
 * server-controlled row (messages, members, settings, artifacts, ...). Several
 * callers already hand-roll a local cache because re-escaping the same id,
 * username or title on every re-render is pure, repeated work. Sharing one
 * bounded memo here removes that duplication for everyone.
 *
 * SECURITY: the key is the FULL canonicalized input string — never a hash or
 * prefix — in a separate cache per escaper, so no two distinct values can
 * collide and a hit can only ever return the output the very same escaper
 * produced earlier. The complete replace chain runs on every miss, so
 * memoization never bypasses a guard. The value is a pure function of its
 * input (no clock, no account, no origin), so there is no stale or cross-user
 * data to leak. Long inputs are deliberately NOT retained: they are still
 * escaped in full, but a hostile payload cannot pin large strings in memory.
 *
 * The hit path is deliberately minimal: a single Map lookup with no recency
 * bookkeeping (FIFO eviction). Re-escaping a short string is already fast, so
 * allocating a composite key or mutating LRU state per hit costs more than the
 * work it saves. Two dedicated caches avoid even a kind prefix. `compute` is a
 * module-level function reference, not a per-call closure, for the same reason.
 */
export const ESCAPE_MEMO_CAP = 512;
/** Inputs longer than this are escaped but never cached (memory bound). */
export const ESCAPE_MEMO_MAX_KEY_LENGTH = 256;
export const escapeHtmlCache = new Map();
export const escapeAttributeCache = new Map();
export const escapeMemoStats = { hits: 0, misses: 0 };

/** Drop every memoized escape (maintenance / memory-pressure escape hatch). */
export function clearEscapeMemo() {
    escapeHtmlCache.clear();
    escapeAttributeCache.clear();
}

/** Reset hit/miss counters (perf regression tests). */
export function resetEscapeMemoStats() {
    escapeMemoStats.hits = 0;
    escapeMemoStats.misses = 0;
}

function _memoEscape(cache, value, compute) {
    const raw = String(value ?? '');
    // Keep the cache bounded by value size as well as entry count.
    if (raw.length > ESCAPE_MEMO_MAX_KEY_LENGTH) return compute(raw);
    const hit = cache.get(raw);
    if (hit !== undefined) {
        escapeMemoStats.hits += 1;
        return hit;
    }
    escapeMemoStats.misses += 1;
    const out = compute(raw);
    if (cache.size >= ESCAPE_MEMO_CAP) {
        cache.delete(cache.keys().next().value); // FIFO eviction
    }
    cache.set(raw, out);
    return out;
}

function _escapeHtmlRaw(raw) {
    return raw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _escapeAttributeRaw(raw) {
    return raw
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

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
    return _memoEscape(escapeHtmlCache, text, _escapeHtmlRaw);
}

export function escapeAttribute(value) {
    return _memoEscape(escapeAttributeCache, value, _escapeAttributeRaw);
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

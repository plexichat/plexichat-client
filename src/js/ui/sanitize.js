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

/**
 * Bounded LRU memo for successful `new URL(trimmed, origin)` parses.
 *
 * `sanitizeUrl` sits on every render path — markdown links, avatars, sticker
 * and emoji pickers, attachments, mentions — so the same handful of URLs are
 * parsed over and over. Each call used to construct a fresh `URL` against the
 * live origin, which re-runs the WHATWG parser for an already-resolved string.
 * The work is pure, so a bounded memo removes the repetition.
 *
 * SECURITY: the guards (control-character rejection, scheme allow-list) still
 * run on EVERY call — a hit only skips the parser, never a guard. Only a
 * *successful* parse is cached; a value that throws is re-parsed next time (a
 * future origin may make it valid). The key is the full trimmed input plus the
 * fully resolved base origin — no credential or user identity is part of it —
 * so no two distinct values can collide and a base/origin change can never
 * hand back a parse from another origin. The memo is additionally flushed when
 * the base origin changes (see `_origin` / `invalidateSanitizeUrlMemo`). The
 * cache is bounded by `SANITIZE_URL_MEMO_CAP` with LRU eviction, so a stream of
 * attacker-supplied unique URLs cannot grow memory without limit.
 */
export const SANITIZE_URL_MEMO_CAP = 256;
const _sanitizeUrlMemo = new Map();
let _sanitizeUrlComputations = 0;
let _sanitizeUrlMemoOrigin = null;
export const sanitizeUrlMemoStats = { hits: 0, misses: 0 };

/** Diagnostics for the perf regression test. */
export function getSanitizeUrlMemoStats() {
    return {
        computations: _sanitizeUrlComputations,
        hits: sanitizeUrlMemoStats.hits,
        misses: sanitizeUrlMemoStats.misses,
        size: _sanitizeUrlMemo.size,
        cap: SANITIZE_URL_MEMO_CAP,
    };
}

/** Reset hit/miss/computation counters (perf regression tests). */
export function resetSanitizeUrlMemoStats() {
    _sanitizeUrlComputations = 0;
    sanitizeUrlMemoStats.hits = 0;
    sanitizeUrlMemoStats.misses = 0;
}

/** Drop every memoized parse (e.g. when the app origin is replaced). */
export function invalidateSanitizeUrlMemo() {
    _sanitizeUrlMemo.clear();
    _sanitizeUrlMemoOrigin = null;
}

/** The base URL resolved lazily so this module imports in Node tests without a DOM. */
function _sanitizeUrlOrigin() {
    const location = globalThis.window?.location;
    return location && typeof location.origin === 'string' ? location.origin : '';
}

/**
 * Cheap, always-executed input guard. Returns the normalized raw value or
 * null when this value must be refused. Kept outside the memo so a cache hit
 * can never weaken a URL guard.
 */
function _normalizeSanitizeUrl(value) {
    if (!value) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;

    // The WHATWG URL parser strips ASCII control characters before it resolves
    // a URL. A payload such as "/\t/evil.example/x.png" therefore parses as the
    // off-site authority "//evil.example/x.png" even though it starts with a
    // single "/" and looks like a safe relative path to every caller that
    // pre-checks the leading separator. Reject raw control characters *before*
    // parsing so the scheme allow-list is applied to the URL the caller
    // actually supplied, not to a parser-normalized lookalike. This mirrors the
    // rule in api/url-safety.js and in the message media/renderer URL gates.
    for (let i = 0; i < trimmed.length; i += 1) {
        const code = trimmed.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return null;
    }
    return trimmed;
}

/** The only place constructing a `URL`; counts every real parser invocation. */
function _buildSanitizeUrl(trimmed, base) {
    _sanitizeUrlComputations += 1;
    try {
        const url = new URL(trimmed, base);
        // Cache the immutable outcome; the scheme allow-list is checked by the
        // caller on every call so distinct allowlists share this parse safely.
        return { protocol: url.protocol, href: url.toString() };
    } catch {
        return null; // failed parse — never cached
    }
}

/**
 * M7: ``data:`` is deliberately NOT in the default allowlist. A
 * ``data:text/html,<svg onload=...>`` URL interpolated into an
 * attribute (markdown links, sticker/emoji pickers, avatars) is a
 * stored-XSS vector, and the server's sticker/emoji allowlists reject
 * it anyway. ``blob:`` stays: local object-URL previews (attachment
 * pickers) and downloaded-media URLs rely on it.
 */
function _sanitizeUrlAllowed(built, allowedSchemes) {
    return built && allowedSchemes.includes(built.protocol) ? built.href : '';
}

/**
 * Uncached baseline ("before" for the perf regression test/bench). Runs the
 * same guards and parser the memoized path uses, but constructs a `URL` every
 * call.
 */
export function sanitizeUrlUncached(value, allowedSchemes = ['http:', 'https:', 'blob:']) {
    const trimmed = _normalizeSanitizeUrl(value);
    if (!trimmed) return '';
    return _sanitizeUrlAllowed(_buildSanitizeUrl(trimmed, _sanitizeUrlOrigin()), allowedSchemes);
}

export function sanitizeUrl(value, allowedSchemes = ['http:', 'https:', 'blob:']) {
    const trimmed = _normalizeSanitizeUrl(value);
    if (!trimmed) return '';
    const base = _sanitizeUrlOrigin();

    // A changed origin invalidates every entry, even though the base is also
    // part of the key — this keeps stale-origin entries from lingering.
    if (_sanitizeUrlMemoOrigin !== base) {
        _sanitizeUrlMemo.clear();
        _sanitizeUrlMemoOrigin = base;
    }

    // JSON.stringify is injective for string arrays, so distinct pairs cannot
    // collide and smuggle one value's parse into another's key.
    const key = JSON.stringify([trimmed, base]);
    let built = _sanitizeUrlMemo.get(key);
    if (built !== undefined) {
        _sanitizeUrlMemo.delete(key);
        _sanitizeUrlMemo.set(key, built); // LRU recency refresh
        sanitizeUrlMemoStats.hits += 1;
    } else {
        sanitizeUrlMemoStats.misses += 1;
        built = _buildSanitizeUrl(trimmed, base);
        if (built) {
            if (_sanitizeUrlMemo.size >= SANITIZE_URL_MEMO_CAP) {
                const oldest = _sanitizeUrlMemo.keys().next().value;
                if (oldest !== undefined) _sanitizeUrlMemo.delete(oldest);
            }
            _sanitizeUrlMemo.set(key, built);
        }
    }
    return _sanitizeUrlAllowed(built, allowedSchemes);
}

export function sanitizeCssColor(value, fallback = '#6b7280') {
    const color = String(value ?? '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    if (/^rgba?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^hsla?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^[a-zA-Z-]+$/.test(color)) return color;
    return fallback;
}

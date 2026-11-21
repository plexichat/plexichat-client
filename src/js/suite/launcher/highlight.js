// Safe search-term highlighting for launcher result cards.
//
// Text is always inserted as text nodes; matches are wrapped in <mark>
// elements built with the DOM API. No HTML from the item or the query is ever
// parsed, so a query like `<img src=x onerror=...>` cannot become live markup.

export const MATCH_CLASS = 'plexisuite-search-match';

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The launcher re-highlights every visible result card on each keystroke, always
// with the same (trimmed) query. Compiling an identical RegExp once per card is
// wasted work in that hot path. Cache the compiled expression by the literal
// needle; an entry depends only on the query text, never on user identity, and
// the cache is bounded so a long-lived session cannot grow it without limit.
// String.prototype.split never mutates a shared regex's lastIndex, so a cached
// global regex is safe to reuse across calls. Exposed as a factory (mirroring
// metadata-cache.js) so reuse and the bound can be asserted deterministically.
export const DEFAULT_REGEX_CACHE_LIMIT = 64;

export function createHighlightRegexCache(limit = DEFAULT_REGEX_CACHE_LIMIT) {
    const max = Math.max(1, Math.floor(Number(limit) || DEFAULT_REGEX_CACHE_LIMIT));
    const map = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;

    return {
        regexFor(needle) {
            let expression = map.get(needle);
            if (expression !== undefined) {
                hits += 1;
                return expression;
            }
            misses += 1;
            expression = new RegExp(`(${escapeRegExp(needle)})`, 'gi');
            map.set(needle, expression);
            while (map.size > max) {
                map.delete(map.keys().next().value);
                evictions += 1;
            }
            return expression;
        },
        clear() {
            map.clear();
            hits = 0;
            misses = 0;
            evictions = 0;
        },
        get size() { return map.size; },
        get stats() { return { hits, misses, evictions, size: map.size, limit: max }; },
    };
}

let sharedRegexCache = null;
export function getHighlightRegexCache() {
    if (!sharedRegexCache) sharedRegexCache = createHighlightRegexCache();
    return sharedRegexCache;
}

/**
 * Split text into non-matching and matching segments for a query. The query is
 * treated as a literal phrase (regex specials escaped) and matched
 * case-insensitively. Returns [{ text, match }] segments.
 *
 * @param {unknown} text
 * @param {string} query
 * @returns {Array<{text: string, match: boolean}>}
 */
export function splitHighlight(text, query) {
    const source = text == null ? '' : String(text);
    const needle = String(query || '').trim();
    if (!needle) return [{ text: source, match: false }];
    const expression = getHighlightRegexCache().regexFor(needle);
    return source.split(expression).filter((part) => part !== '').map((part) => ({
        text: part,
        match: part.toLowerCase() === needle.toLowerCase(),
    }));
}

/**
 * Build a DocumentFragment wrapping matches in <mark>. Returns null when the
 * query is empty or nothing matched, so callers can keep the fast textContent
 * path in the common case.
 *
 * @param {unknown} text
 * @param {string} query
 * @param {string} [className]
 * @returns {DocumentFragment|null}
 */
export function highlightText(text, query, className = MATCH_CLASS) {
    const segments = splitHighlight(text, query);
    if (!segments.some((segment) => segment.match)) return null;
    const fragment = document.createDocumentFragment();
    for (const segment of segments) {
        if (!segment.match) {
            fragment.appendChild(document.createTextNode(segment.text));
            continue;
        }
        const mark = document.createElement('mark');
        mark.className = className;
        mark.textContent = segment.text;
        fragment.appendChild(mark);
    }
    return fragment;
}

/**
 * Set an element's content, highlighting query matches. Falls back to plain
 * text when there is nothing to highlight.
 *
 * @param {HTMLElement} element
 * @param {unknown} text
 * @param {string} query
 */
export function setHighlightedText(element, text, query) {
    if (!element) return;
    const fragment = highlightText(text, query);
    if (fragment) element.replaceChildren(fragment);
    else element.textContent = text == null ? '' : String(text);
}

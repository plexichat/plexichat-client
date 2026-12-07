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

// Caching the compiled RegExp above avoids recompiling it, but the launcher
// still re-runs `source.split(...).filter(...).map(...)` in highlightText for
// every card on every render, even when that card's text and the (trimmed)
// query are exactly the same as the last time it was highlighted. Scrolling,
// reordering, a selection change or any other re-render with an unchanged query
// repeats that work needlessly. Cache the derived segment array itself, keyed
// by the pair of normalized inputs. Segment arrays are immutable (callers only
// read them) and are safe to share. This sits in the DOM-building path rather
// than splitHighlight, leaving splitHighlight's regex-cache behavior untouched.
// A length-prefixed composite key keeps arbitrary text/query pairs
// collision-free, and a fixed FIFO bound keeps memory predictable for a
// long-lived session (evicting the oldest on insert is cheaper than a per-hit
// recency shuffle, which dominated the hot path). Exposed as a factory
// (mirroring the regex cache) so reuse and the bound can be asserted
// deterministically.
export const DEFAULT_SEGMENT_CACHE_LIMIT = 128;

export function createHighlightSegmentsCache(limit = DEFAULT_SEGMENT_CACHE_LIMIT) {
    const max = Math.max(1, Math.floor(Number(limit) || DEFAULT_SEGMENT_CACHE_LIMIT));
    const map = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;

    return {
        segmentsFor(text, query) {
            const source = text == null ? '' : String(text);
            const needle = String(query || '').trim();
            // Length-prefixing the text makes the composite key unambiguous
            // even when either half contains the separator or a colon.
            const key = `${source.length}:${source}${needle}`;
            const cached = map.get(key);
            if (cached !== undefined) {
                hits += 1;
                return cached;
            }
            misses += 1;
            const segments = splitHighlight(source, needle);
            map.set(key, segments);
            while (map.size > max) {
                map.delete(map.keys().next().value);
                evictions += 1;
            }
            return segments;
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

let sharedSegmentsCache = null;
export function getHighlightSegmentsCache() {
    if (!sharedSegmentsCache) sharedSegmentsCache = createHighlightSegmentsCache();
    return sharedSegmentsCache;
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
    // The launcher renders most cards with no active search query (cardQuery()
    // is '' in the common case). There is nothing to highlight then, so skip
    // the segments cache entirely: caching one plain segment per card only
    // consumes the bounded 128-entry budget and evicts entries that could be
    // reused once a query is typed, while repeating key-building work on every
    // re-render. splitHighlight already short-circuits an empty needle; mirror
    // that fast path here before any cache lookup.
    if (!String(query || '').trim()) return null;
    // Reuse the derived segments when the same text/query pair is highlighted
    // again (re-renders with an unchanged query). splitHighlight itself is left
    // untouched so its own regex-cache semantics stay intact.
    const segments = getHighlightSegmentsCache().segmentsFor(text, query);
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

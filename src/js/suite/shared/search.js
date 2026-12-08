/**
 * Shared PlexiSuite search helpers.
 *
 * Single implementation of the two concerns every suite/chat search surface
 * duplicates: free-text matching over a field list, and keystroke debouncing
 * with request-sequence protection. Used by the launcher home search, the
 * domain app homes (Stash/Sum/Scribe/Script/Board), and the chat-side
 * artifacts pane.
 *
 * Every keystroke used to rebuild the lowercased search haystack ("index
 * entry") for every item from scratch. The haystack depends only on the item's
 * text, never on the query, so it is now memoized per item in a bounded LRU
 * cache. The cache is keyed by the item object (a cheap pointer lookup - no
 * hashing of long haystack strings), and every entry carries the exact field
 * values / raw text it was built from. A changed value misses and rebuilds,
 * so an in-place edit can never return a stale haystack. The fixed entry cap
 * keeps a large catalog from growing memory without bound.
 */

/**
 * Hard cap on cached per-item haystacks. A fixed LRU bound keeps index memory
 * predictable while letting the small hot set of visible rows keep hitting.
 */
export const SEARCH_INDEX_CACHE_CAP = 512;

/**
 * Bounded LRU: item (object/value) -> entry. Map keys are the items themselves,
 * so lookups are pointer-speed rather than O(haystack length) string hashing.
 */
export const searchIndexCache = new Map();

/** Diagnostics: how many haystacks were actually built (i.e. cache misses). */
export const searchIndexComputes = { count: 0 };

/**
 * Diagnostics: how many field-list keys were derived. filterByText() used to
 * pay this per item per keystroke; it now derives one key per query and shares
 * it across the whole item pass.
 */
export const searchIndexKeyBuilds = { count: 0 };

/** True when two arrays of field values are element-for-element identical. */
function sameParts(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        // Object.is also treats NaN as equal to itself (stringified as "NaN").
        if (!Object.is(a[i], b[i])) return false;
    }
    return true;
}

/**
 * Collision-free key for a list of field names. Call sites pass a fresh array
 * literal on every query, so the key must describe the field list's *content*
 * rather than its identity. Length-prefixing keeps odd names unambiguous.
 */
function fieldsKey(fields) {
    searchIndexKeyBuilds.count += 1;
    return fields
        .map((field) => String(field))
        .map((field) => field.length + ':' + field)
        .join('|');
}

/** Record a fresh (miss) derivation, evicting the LRU entry when at the cap. */
function store(item, entry) {
    searchIndexComputes.count += 1;
    if (searchIndexCache.size >= SEARCH_INDEX_CACHE_CAP) {
        const oldest = searchIndexCache.keys().next().value;
        if (oldest !== undefined) searchIndexCache.delete(oldest);
    }
    searchIndexCache.set(item, entry);
    return entry.lower;
}

/**
 * Field-list path of haystackFor. `key` is the already-derived fieldsKey so a
 * caller filtering many items with one field list pays for the key once.
 *
 * @param {*} item
 * @param {Array<string>} fields
 * @param {string} key
 * @returns {string} lowercased haystack
 */
function haystackForFieldList(item, fields, key) {
    const entry = searchIndexCache.get(item);
    const parts = fields.map((field) => item?.[field]);
    if (entry && !entry.isFunction && entry.fieldsKey === key && sameParts(entry.parts, parts)) {
        // Refresh recency without changing the (immutable) cached value.
        searchIndexCache.delete(item);
        searchIndexCache.set(item, entry);
        return entry.lower;
    }
    const raw = parts.join(' ');
    return store(item, {
        isFunction: false,
        fieldsKey: key,
        parts,
        lower: String(raw || '').toLowerCase(),
    });
}

/**
 * Return the lowercased haystack for `item`, building it only when the item's
 * searchable text actually changed.
 *
 * For an array of field names we read the values and compare them with the
 * cached entry's values (and the field-list key) - no join or lowercase on a
 * hit. For a haystack function we call it to obtain the raw text (needed to
 * detect a change) but still skip the lowercasing on a hit. Neither path keys
 * on the `fields` object identity: call sites create fresh arrays/functions on
 * every keystroke, and equality is decided by field-list content / raw text.
 * The original ``String(raw || '')`` normalization is preserved byte-for-byte.
 *
 * @param {*} item
 * @param {Array<string>|Function} fields
 * @returns {string} lowercased haystack
 */
export function haystackFor(item, fields) {
    if (typeof fields === 'function') {
        const entry = searchIndexCache.get(item);
        const raw = fields(item);
        if (entry && entry.isFunction && entry.raw === raw) {
            // Refresh recency without changing the (immutable) cached value.
            searchIndexCache.delete(item);
            searchIndexCache.set(item, entry);
            return entry.lower;
        }
        return store(item, { isFunction: true, raw, lower: String(raw || '').toLowerCase() });
    }

    return haystackForFieldList(item, fields, fieldsKey(fields));
}

/** Test/maintenance helper: drop every cached haystack and reset diagnostics. */
export function clearSearchIndexCache() {
    searchIndexCache.clear();
    searchIndexComputes.count = 0;
    searchIndexKeyBuilds.count = 0;
}

/**
 * Case-insensitive substring filter over the given fields of each item.
 * Non-string field values are stringified; missing fields are skipped.
 *
 * @param {Array<object>} items
 * @param {string} query Raw (untrimmed) query; empty query returns all items.
 * @param {Array<string>|Function} fields Field names to match, or a function
 *   returning the haystack string for an item.
 * @returns {Array<object>}
 */
export function filterByText(items, query, fields) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return items;
    // The query changes on every keystroke while the per-item haystacks do
    // not, so repeated queries reuse the already-lowercased index entries.
    if (typeof fields === 'function') {
        return items.filter((item) => haystackFor(item, fields).includes(needle));
    }
    // Every item in this pass shares the same field list: derive its key once
    // instead of rebuilding it (map+join over the names) for each item.
    const key = fieldsKey(fields);
    return items.filter((item) => haystackForFieldList(item, fields, key).includes(needle));
}

/**
 * Human-readable, screen-reader-friendly result count.
 *
 * @param {number} count
 * @returns {string} "No results" / "1 result" / "N results"
 */
export function formatResultCount(count) {
    const value = Math.max(0, Math.trunc(Number(count) || 0));
    if (value === 0) return 'No results';
    return `${value} result${value === 1 ? '' : 's'}`;
}

/**
 * A cancellable debounce "gate" for search inputs: callers await ``wait()``
 * before firing an expensive (server) search, and any newer input cancels the
 * pending wait. One gate per search surface.
 *
 * @returns {{cancel: () => void, wait: (ms?: number) => Promise<void>, pending: () => boolean}}
 */
export function createDebounceGate() {
    let timer = null;
    let notify = null;
    return {
        cancel() {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            if (notify) {
                const resolve = notify;
                notify = null;
                resolve();
            }
        },
        wait(ms = 200) {
            this.cancel();
            return new Promise((resolve) => {
                notify = resolve;
                timer = setTimeout(() => {
                    timer = null;
                    notify = null;
                    resolve();
                }, ms);
            });
        },
        pending() {
            return timer !== null;
        },
    };
}

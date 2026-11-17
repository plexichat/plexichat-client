// Bounded cache of formatted item metadata for launcher cards.
//
// Card detail lines (content type, size, modified date) were re-formatted from
// scratch on every render, and every re-render of a large grid re-ran the same
// Number/Date/toLocaleDateString work for the same items. This module memoizes
// those strings by item id with a bounded LRU and a value signature, so an
// unchanged item reuses its formatted text while an edited item (new size or
// timestamp) is recomputed and an old entry is evicted at the capacity bound.

export const DEFAULT_CACHE_LIMIT = 256;

/**
 * A bounded LRU cache. `get(key, signature, compute)` recomputes only when the
 * key is absent or its signature changed.
 */
export function createMetadataCache(limit = DEFAULT_CACHE_LIMIT) {
    const max = Math.max(1, Math.floor(Number(limit) || DEFAULT_CACHE_LIMIT));
    const map = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;

    return {
        get(key, signature, compute) {
            const entry = map.get(key);
            if (entry && entry.sig === signature) {
                hits += 1;
                map.delete(key);
                map.set(key, entry); // most-recently-used at the tail
                return entry.value;
            }
            misses += 1;
            const value = compute();
            map.delete(key);
            map.set(key, { value, sig: signature });
            while (map.size > max) {
                map.delete(map.keys().next().value);
                evictions += 1;
            }
            return value;
        },
        clear() {
            map.clear();
            hits = 0;
            misses = 0;
            evictions = 0;
        },
        has(key) { return map.has(key); },
        get size() { return map.size; },
        get stats() { return { hits, misses, evictions, size: map.size, limit: max }; },
    };
}

/** Signature of the fields that can change a Stash item's formatted meta line. */
export function stashMetaSignature(item) {
    const md = item && typeof item.metadata === 'object' ? item.metadata : {};
    return [
        item?.updated_at || item?.modified_at || 0,
        md.size || 0,
        md.content_type || '',
        item?.item_type || '',
        item?.scope || '',
    ].join('|');
}

let shared = null;
export function getMetadataCache() {
    if (!shared) shared = createMetadataCache();
    return shared;
}

/** Cached locale date for an epoch-millisecond timestamp. */
export function cachedFormatDate(value, cache = getMetadataCache()) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '';
    return cache.get(`date:${n}`, String(n), () => new Date(n).toLocaleDateString());
}

/** Cached human-readable byte size for metadata that carries a raw byte count. */
export function cachedFormatSize(bytes, cache = getMetadataCache()) {
    const size = Number(bytes) || 0;
    return cache.get(`size:${size}`, String(size), () => {
        if (size <= 0) return '';
        if (size < 1024) return `${size} B`;
        if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
        return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    });
}

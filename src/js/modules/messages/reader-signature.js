/**
 * Bounded memo for the read-receipt signature used by
 * `MessageUI.messageSignature()`.
 *
 * `messageSignature()` runs for every rendered row on every repaint (presence
 * bursts, typing indicators, reaction/read events). It used to rebuild
 * `(message.read_by || []).map(r => String(r.id)).join(',')` inline on each of
 * those passes. `read_by` is a server-controlled `ReaderInfo[]` that can grow
 * large on busy messages, so a repaint of hundreds of rows paid that
 * O(rows * readers) walk again and again even though only one message's
 * receipts changed.
 *
 * The signature is a pure function of one message's `read_by` array. Cache it
 * in a fixed-size, oldest-first Map (LRU on hit). Two guards keep a stale value
 * from ever reaching a signature:
 *   - the entry remembers the exact `read_by` array *reference* and its
 *     *length*, so a replaced array (REST backfill / handleMessageUpdate) or an
 *     in-place push (handleMessageAck) recomputes;
 *   - every in-place read_by mutation calls invalidateReaderSignature() before
 *     the repaint, so even a same-length in-place edit can never be served from
 *     the cache.
 * The cap keeps server-controlled message ids from growing the cache without
 * limit. Only the signature string is cached -- reader names/avatars shown in
 * the readers modal are still derived fresh from the live array.
 */

export const READER_SIGNATURE_MAX = 256;

/** @type {Map<string, {array: any[], length: number, signature: string}>} */
const _readerSignatureMemo = new Map();

/** Diagnostics for perf regression tests (number of real derivations). */
let _computations = 0;
export function getReaderSignatureStats() {
    return {
        computations: _computations,
        size: _readerSignatureMemo.size,
        cap: READER_SIGNATURE_MAX,
    };
}
export function resetReaderSignatureStats() {
    _computations = 0;
}

/**
 * Pure aggregation of one message's `read_by` into the render signature.
 * Kept separate from the memo so the computation can be tested in isolation.
 * ReaderInfo entries are objects with `id`; legacy code could carry bare
 * strings, so both shapes are handled exactly as the inline expression did.
 * @param {Array<{id?: string|number}|string>|undefined} readBy
 * @returns {string}
 */
export function aggregateReaderSignature(readBy) {
    if (!Array.isArray(readBy) || readBy.length === 0) return '';
    return readBy.map(r => String((r && r.id) ?? r)).join(',');
}

/**
 * Memoized read-receipt signature for one message. Cheap identity/length checks
 * guard against mutations not routed through the invalidation hook.
 * @param {{id?: string|number, read_by?: Array}} message
 * @returns {string}
 */
export function getReaderSignature(message) {
    const readBy = message?.read_by;
    const key = String(message?.id ?? '');
    const length = Array.isArray(readBy) ? readBy.length : 0;
    const cached = _readerSignatureMemo.get(key);
    if (cached && cached.array === readBy && cached.length === length) {
        // Refresh recency on hit without changing the immutable cached value.
        _readerSignatureMemo.delete(key);
        _readerSignatureMemo.set(key, cached);
        return cached.signature;
    }

    _computations += 1;
    const signature = aggregateReaderSignature(readBy);
    const max = Number(READER_SIGNATURE_MAX) > 0 ? READER_SIGNATURE_MAX : 256;
    if (_readerSignatureMemo.size >= max) {
        const oldest = _readerSignatureMemo.keys().next().value;
        if (oldest !== undefined) _readerSignatureMemo.delete(oldest);
    }
    _readerSignatureMemo.set(key, { array: readBy, length, signature });
    return signature;
}

/**
 * Drop the memoized signature for one message (or every message when called
 * with no id). Every in-place read_by mutation must call this before repaint.
 * @param {string|number|null} [messageId]
 */
export function invalidateReaderSignature(messageId) {
    if (messageId === null || messageId === undefined) {
        _readerSignatureMemo.clear();
        return;
    }
    _readerSignatureMemo.delete(String(messageId));
}

/** Test/maintenance helper: current number of cached signatures. */
export function readerSignatureCacheSize() {
    return _readerSignatureMemo.size;
}

/** Test/maintenance helper: drop every memoized signature. */
export function clearReaderSignatureCache() {
    _readerSignatureMemo.clear();
}

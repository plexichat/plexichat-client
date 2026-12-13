/**
 * Reaction aggregation memo for the message render path.
 *
 * MessageUI.messageSignature() used to rebuild the reaction string for every
 * row on every repaint: `(message.reactions || []).map(...).join(',')`. A
 * busy-channel reaction event repaints hundreds of rows, so that pure work was
 * repeated hundreds of times even though only one message's reactions moved.
 *
 * The result depends only on a message's reaction array. Cache it in a fixed
 * size, oldest-first Map (LRU on hit). Two guards keep a stale value from ever
 * reaching a row:
 *   - the cached entry remembers the exact reactions *array reference*, so a
 *     message object replaced by a REST backfill (new array) recomputes;
 *   - every in-place mutation goes through invalidateReactionAggregate() from
 *     message-reactions.js / message-state.js, so optimistic toggles and socket
 *     reaction events drop the entry before the repaint.
 * The cap keeps server-controlled message ids from growing the cache without
 * limit. Escaping/handlers are deliberately not cached — only the derived
 * signature string is.
 */

export const REACTION_AGGREGATE_MAX = 256;

/** @type {Map<string, {array: any[], signature: string}>} */
const _reactionAggregateMemo = new Map();

/** Diagnostics: how many times a reaction array was actually aggregated. */
export const reactionAggregateComputes = { count: 0 };

/**
 * Pure aggregation of one message's reactions into the render signature.
 * Kept separate from the memo so the computation can be tested in isolation.
 * @param {Array<{emoji: string, count: number, me: boolean}>|undefined} reactions
 * @returns {string}
 */
export function aggregateReactionSignature(reactions) {
    if (!Array.isArray(reactions) || reactions.length === 0) return '';
    return reactions
        .map(r => `${r?.emoji}:${r?.count}:${r?.me ? 1 : 0}`)
        .join(',');
}

/**
 * Memoized reaction signature for one message. Cheap identity/length checks
 * guard against array replacement not routed through our invalidation hooks.
 * @param {{id?: string|number, reactions?: Array}} message
 * @returns {string}
 */
export function getReactionSignature(message) {
    const reactions = message?.reactions;
    // Fast path: most rows in a channel carry no reactions, and their signature
    // is always ''. Caching those used to cost a Map read, a recency
    // delete/set and a write per row on every repaint, and let reaction-less
    // rows evict the entries that actually save aggregation work.
    if (!Array.isArray(reactions) || reactions.length === 0) return '';

    const key = String(message?.id ?? '');
    const cached = _reactionAggregateMemo.get(key);
    if (cached && cached.array === reactions && cached.length === reactions.length) {
        // Refresh recency on hit without changing the immutable cached value.
        _reactionAggregateMemo.delete(key);
        _reactionAggregateMemo.set(key, cached);
        return cached.signature;
    }

    reactionAggregateComputes.count += 1;
    const signature = aggregateReactionSignature(reactions);
    const max = Number(REACTION_AGGREGATE_MAX) > 0 ? REACTION_AGGREGATE_MAX : 256;
    if (_reactionAggregateMemo.size >= max) {
        const oldest = _reactionAggregateMemo.keys().next().value;
        if (oldest !== undefined) _reactionAggregateMemo.delete(oldest);
    }
    _reactionAggregateMemo.set(key, {
        array: reactions,
        length: reactions.length,
        signature,
    });
    return signature;
}

/**
 * Drop the memoized signature for one message (or every message when called
 * with no id). Every reaction mutation must call this before its repaint.
 * @param {string|number|null} [messageId]
 */
export function invalidateReactionAggregate(messageId) {
    if (messageId === null || messageId === undefined) {
        _reactionAggregateMemo.clear();
        return;
    }
    _reactionAggregateMemo.delete(String(messageId));
}

/** Test/maintenance helper: current number of cached signatures. */
export function reactionAggregateCacheSize() {
    return _reactionAggregateMemo.size;
}

/** Test/maintenance helper: drop every memoized reaction signature. */
export function clearReactionAggregateCache() {
    _reactionAggregateMemo.clear();
    reactionAggregateComputes.count = 0;
}

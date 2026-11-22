/**
 * Bounded, version-keyed memo for the channel-list grouping.
 *
 * renderChannelList() used to run a chain of `.filter()` passes over
 * AppState.channels[serverId] on every render: one for categories, one for
 * uncategorized channels, and one more per category for its children. The same
 * list is rendered repeatedly — cached load followed by fresh load, every
 * gateway create/update/delete, server re-selection and unread refreshes — so
 * the identical grouping was recomputed over and over for an unchanged list.
 *
 * The grouping is now derived once per (server, channel-state version) and
 * kept in a bounded LRU. Every mutation of AppState.channels[serverId] advances
 * the version through bumpChannelStateVersion() before the next render, so a
 * memo entry is only reused while the underlying list is unchanged. The fixed
 * entry cap stops a hostile stream of server ids / versions from growing the
 * cache without bound.
 *
 * @module modules/servers/channels-list-memo
 */

/** Maximum number of derived grouping snapshots retained by the memo. */
export const CHANNEL_LIST_MEMO_CAP = 64;

let _stateVersion = 0;

/** @type {Map<string, {categories: Array, uncategorized: Array, byCategory: Map}>} */
const _memo = new Map();

/** Shared empty bucket so categories with no children allocate nothing. */
const EMPTY_BUCKET = Object.freeze([]);

/**
 * Advance the channel-state version. Called after every in-place or replacing
 * mutation of AppState.channels[serverId], before the next render.
 * @returns {number} the new version
 */
export function bumpChannelStateVersion() {
    _stateVersion += 1;
    return _stateVersion;
}

/** @returns {number} the current channel-state version */
export function getChannelStateVersion() {
    return _stateVersion;
}

/** Drop every cached grouping (hard state resets and tests). */
export function clearChannelListMemo() {
    _memo.clear();
}

/** @returns {number} live memo entries (for boundedness checks). */
export function channelListMemoSize() {
    return _memo.size;
}

/** @returns {Array} the shared immutable empty bucket */
export function emptyChannelBucket() {
    return EMPTY_BUCKET;
}

/**
 * Pure grouping of a channel list. Equivalent to the filter passes that used
 * to live inline in renderChannelList(): categories, uncategorized channels,
 * and channels keyed by their category id. A channel that references a
 * category which no longer exists stays in byCategory but is never rendered —
 * the same behaviour as the old per-category filter.
 *
 * @param {unknown} channels
 * @param {{channelVisits?: number}} [stats] optional counters for benchmarks
 * @returns {{categories: Array, uncategorized: Array, byCategory: Map}}
 */
export function deriveChannelGroups(channels, stats) {
    const list = Array.isArray(channels) ? channels : [];
    const categories = [];
    const uncategorized = [];
    const byCategory = new Map();

    for (const channel of list) {
        if (stats) stats.channelVisits = (stats.channelVisits || 0) + 1;
        if (!channel || typeof channel !== 'object') continue;
        if (channel.channel_type === 'category') {
            categories.push(channel);
        } else if (!channel.category_id) {
            uncategorized.push(channel);
        } else {
            let bucket = byCategory.get(channel.category_id);
            if (!bucket) {
                bucket = [];
                byCategory.set(channel.category_id, bucket);
            }
            bucket.push(channel);
        }
    }
    return { categories, uncategorized, byCategory };
}

/**
 * Return the grouping for a server, computing it only when the channel-state
 * version changed (or the previous entry was evicted). Hits refresh LRU
 * recency without changing the cached (immutable) grouping.
 *
 * @param {string|number} serverId
 * @param {unknown} channels
 */
export function getCachedChannelGroups(serverId, channels) {
    const key = `${String(serverId)}\u0000${_stateVersion}`;
    const hit = _memo.get(key);
    if (hit) {
        _memo.delete(key);
        _memo.set(key, hit);
        return hit;
    }
    const groups = deriveChannelGroups(channels);
    if (_memo.size >= CHANNEL_LIST_MEMO_CAP) {
        const oldest = _memo.keys().next().value;
        if (oldest !== undefined) _memo.delete(oldest);
    }
    _memo.set(key, groups);
    return groups;
}

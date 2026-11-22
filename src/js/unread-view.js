/**
 * Derived unread "surface" state with bounded, version-keyed memoization.
 *
 * `updateUnreadUI()` (modules/servers/parts/server-unread-create.js) used to
 * rebuild a full `channelId -> serverId` map from every channel of every server
 * and re-aggregate unread counts on every call. A single busy gateway burst can
 * call it dozens of times while the channel roster and the count map have not
 * changed, so the same O(all channels + all unread rows) work repeated for
 * nothing.
 *
 * This module owns that derivation. It is keyed on a *state version*: a cheap
 * signature of exactly the inputs the projection reads. A repeated read with an
 * unchanged version returns the identical object with no recomputation; the
 * relevant mutations change the signature, so a stale projection cannot be
 * served. The memo is a bounded LRU so a hostile/large roster cannot
 * grow it without limit, and `invalidateUnreadView()` gives mutation sites an
 * explicit way to drop every entry immediately.
 *
 * SECURITY: the guards that used to live inline still run on every miss. All
 * keys are stringified and written to null-prototype objects (a server id of
 * `"__proto__"` can no longer walk into Object.prototype), count coercion still
 * goes through the shared `computeTotalUnread` normalizer, and the memo never
 * stores caller-provided objects as keys — only an immutable, collision-free
 * signature string. Memoization therefore never bypasses a check.
 */

import { computeTotalUnread } from './unread-badge.js';

/** How many distinct state versions are retained (LRU). */
export const UNREAD_VIEW_CACHE_CAP = 8;

/** `version -> view` LRU. Map insertion order is the recency order. */
export const unreadViewCache = new Map();

/** Diagnostics counter for perf regression tests (number of real derivations). */
let _computations = 0;
export function getUnreadViewStats() {
    return { computations: _computations, size: unreadViewCache.size, cap: UNREAD_VIEW_CACHE_CAP };
}
export function resetUnreadViewStats() {
    _computations = 0;
}

/** Drop every memoized projection (call after a bulk/untracked state mutation). */
export function invalidateUnreadView() {
    unreadViewCache.clear();
}

function sep(value) {
    // Neutralise the signature's own separators so a key can never forge a
    // partition (string replaceAll avoids a control-character regex).
    return String(value == null ? '' : value)
        .replaceAll('\u0000', '?')
        .replaceAll('\u0001', '?');
}

/**
 * Stable, O(1) identity token for a channel array. Channel rosters are mutated
 * by replace / push / splice (all of which change either the array reference or
 * its length), so identity + length is a cheap version for the channel side of
 * the projection — no O(all channels) scan on every unread event.
 */
const _arrayIds = new WeakMap();
let _nextArrayId = 1;
function arrayVersion(list) {
    let id = _arrayIds.get(list);
    if (id === undefined) {
        id = _nextArrayId;
        _nextArrayId += 1;
        _arrayIds.set(list, id);
    }
    return `${id}:${list.length}`;
}

/**
 * Version the relevant state: a signature that changes whenever an input the
 * projection reads changes. The channel roster is versioned by array identity
 * + length (O(number of servers)); the small, frequently-changing unread map is
 * versioned by a full, collision-free content signature. Raw concatenation
 * (not a lossy hash) guarantees a changed input can never reuse an old entry.
 *
 * @param {{unreadCounts?: object, channels?: object, notifTotal?: number}} state
 * @returns {string}
 */
export function unreadStateVersion(state = {}) {
    const parts = [];

    const channels = state.channels && typeof state.channels === 'object' ? state.channels : {};
    for (const serverId of Object.keys(channels)) {
        const list = channels[serverId];
        if (!Array.isArray(list)) continue;
        parts.push(sep(serverId) + '\u0001' + arrayVersion(list));
    }

    const counts = state.unreadCounts && typeof state.unreadCounts === 'object'
        ? state.unreadCounts
        : {};
    for (const channelId of Object.keys(counts)) {
        parts.push(sep(channelId) + '\u0001' + sep(counts[channelId]));
    }

    parts.push('\u0000notif:' + sep(state.notifTotal));
    return parts.join('\u0000');
}

/**
 * Pure projection. Equivalent to the inline block previously in
 * `updateUnreadUI()`, with null-prototype maps so server-controlled ids cannot
 * reach inherited properties.
 *
 * @param {{unreadCounts?: object, channels?: object, notifTotal?: number}} state
 * @returns {{channelToServer: object, serverUnreads: object, dmUnreads: number[], total: number}}
 */
export function deriveUnreadView(state = {}) {
    const counts = state.unreadCounts && typeof state.unreadCounts === 'object'
        ? state.unreadCounts
        : {};
    const channels = state.channels && typeof state.channels === 'object' ? state.channels : {};

    const channelToServer = Object.create(null);
    for (const serverId of Object.keys(channels)) {
        const list = channels[serverId];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i += 1) {
            const channel = list[i];
            if (!channel || channel.id == null) continue;
            channelToServer[String(channel.id)] = String(serverId);
        }
    }

    const serverUnreads = Object.create(null);
    const dmUnreads = [];
    for (const channelId of Object.keys(counts)) {
        const count = counts[channelId];
        if (!(count > 0)) continue;
        const serverId = channelToServer[String(channelId)];
        if (serverId) {
            serverUnreads[serverId] = (serverUnreads[serverId] || 0) + count;
        } else {
            dmUnreads.push(count);
        }
    }

    return {
        channelToServer,
        serverUnreads,
        dmUnreads,
        total: computeTotalUnread(counts, state.notifTotal),
    };
}

/**
 * Return the derived unread view for `state`, recomputing only when the state
 * version changes. The returned object is immutable by contract — callers must
 * read it, not mutate it.
 *
 * @param {{unreadCounts?: object, channels?: object, notifTotal?: number}} state
 * @returns {{channelToServer: object, serverUnreads: object, dmUnreads: number[], total: number}}
 */
export function getUnreadView(state = {}) {
    const version = unreadStateVersion(state);
    const cached = unreadViewCache.get(version);
    if (cached !== undefined) {
        // Refresh LRU recency without touching the (immutable) value.
        unreadViewCache.delete(version);
        unreadViewCache.set(version, cached);
        return cached;
    }

    _computations += 1;
    const view = deriveUnreadView(state);
    unreadViewCache.set(version, view);
    while (unreadViewCache.size > UNREAD_VIEW_CACHE_CAP) {
        unreadViewCache.delete(unreadViewCache.keys().next().value);
    }
    return view;
}

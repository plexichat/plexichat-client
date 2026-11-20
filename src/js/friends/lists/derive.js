/**
 * Pure derivation of the friends-sidebar model from the raw app state inputs.
 *
 * renderFriendsListNow() used to run this whole pipeline inline on every
 * sidebar rebuild: drop self, dedupe by user id, bucket by relationship
 * status, merge DM-only conversations and drop blocked/pending ids from the
 * DM section. None of that touches the DOM, yet a burst of relationship /
 * live-update renders re-ran every pass (including an O(dm²) dedupe) against
 * the same roster.
 *
 * The result is memoized in a bounded, least-recently-used cache keyed by the
 * identities and order of the source entries. Every change that can alter the
 * grouping (a replaced/added/removed entry, a different current user) produces
 * a different key, so a stale model can never be returned; in-place presence
 * edits need no new derivation because the model holds the live entry objects.
 * The cap keeps a hostile roster from pinning unbounded memory, and
 * invalidateFriendListModel() is an explicit escape hatch for wholesale loads.
 *
 * @module friends/lists/derive
 */

/** Maximum number of derived models retained by the LRU cache. */
export const FRIEND_LIST_MODEL_CACHE_CAP = 32;

/** Exported so tests can assert the cap and force a clean slate. */
export const friendListModelCache = new Map();

// Stable numeric ids for source objects. The app only ever mutates a
// relationship's `presence` in place; every change to a grouping field
// (user_id / status) or to the roster membership replaces the object itself
// (handleRelationshipAdd spreads a new entry, loads produce fresh entries).
// The derived model also holds references to those live objects, so an
// in-place presence edit is visible on a memo hit without a new derivation.
// Keying on identity therefore invalidates exactly when the *structure* can
// change, and does so with one O(1) lookup per entry instead of re-serializing
// every field on every render.
const _objectIds = new WeakMap();
let _nextObjectId = 1;

function _objectId(value) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return 0;
    let id = _objectIds.get(value);
    if (id === undefined) {
        id = _nextObjectId;
        _nextObjectId += 1;
        _objectIds.set(value, id);
    }
    return id;
}

function _mix(h, code) {
    return Math.imul(h ^ code, 16777619) >>> 0;
}

/**
 * Build a compact key from the identities and order of the source entries.
 * See the note above for why identity is sufficient here (and why it is much
 * cheaper than re-serializing every field on every render).
 *
 * @param {Array<Object>} relationships - Raw relationship entries.
 * @param {Array<Object>} dmChannels - Raw DM channel entries.
 * @param {unknown} currentUserId - Resolved id of the current user.
 * @returns {string} A fingerprint unique to these inputs.
 */
export function deriveFriendListFingerprint(relationships, dmChannels, currentUserId) {
    const rels = Array.isArray(relationships) ? relationships : [];
    const dms = Array.isArray(dmChannels) ? dmChannels : [];
    let h = 0x811c9dc5;
    const uid = String(currentUserId ?? '');
    h = _mix(h, uid.length);
    for (let i = 0; i < uid.length; i += 1) h = _mix(h, uid.charCodeAt(i));
    h = _mix(h, rels.length);
    for (const r of rels) h = _mix(h, _objectId(r));
    h = _mix(h, dms.length);
    for (const ch of dms) h = _mix(h, _objectId(ch));
    return h.toString(36);
}

/**
 * Canonical blocked-id set for the sidebar render path. Blocks live in the
 * relationships store (status === 'blocked'); no separate block-list exists.
 * @param {Array<Object>} relationships - Relationship entries.
 * @returns {Set<string>} Blocked user ids as strings.
 */
export function getBlockedUserIds(relationships) {
    const ids = new Set();
    for (const r of Array.isArray(relationships) ? relationships : []) {
        if (r?.status === 'blocked' && r.user_id !== undefined && r.user_id !== null) {
            ids.add(String(r.user_id));
        }
    }
    return ids;
}

/**
 * Pure derivation of the sidebar model. Kept separate from the memo so the
 * computation is directly testable and so a cache miss still runs exactly the
 * guards/ordering the inline code used to run.
 *
 * @param {Array<Object>} relationships - Raw relationship entries.
 * @param {Array<Object>} dmChannels - Raw DM channel entries.
 * @param {unknown} currentUserId - Resolved id of the current user.
 * @returns {Object} Buckets, id sets and ordered arrays used for rendering.
 */
export function deriveFriendListModel(relationships, dmChannels, currentUserId) {
    const selfId = String(currentUserId ?? '');
    const rels = Array.isArray(relationships) ? relationships : [];
    const channels = Array.isArray(dmChannels) ? dmChannels : [];

    // Drop self, then dedupe by user id (first occurrence wins).
    const otherRelationships = rels.filter(r => String(r.user_id) !== selfId);
    const seenUserIds = new Set();
    const uniqueRelationships = otherRelationships.filter(r => {
        const uid = String(r.user_id);
        if (seenUserIds.has(uid)) return false;
        seenUserIds.add(uid);
        return true;
    });

    // Bucket by status.
    const pendingIncoming = uniqueRelationships.filter(r => r.status === 'pending_incoming');
    const pendingOutgoing = uniqueRelationships.filter(r => r.status === 'pending_outgoing');
    const friends = uniqueRelationships.filter(r => r.status === 'friend');
    const blocked = uniqueRelationships.filter(r => r.status === 'blocked');

    // Blocked ids are derived from *all* relationships, not just the deduped
    // ones, so a stale duplicate can never leak into the DM section.
    const blockedIds = getBlockedUserIds(rels);
    const friendUserIds = new Set(friends.map(f => String(f.user_id)));
    const hiddenUserIds = new Set(
        [...pendingIncoming, ...pendingOutgoing].map(r => String(r.user_id)),
    );
    for (const id of blockedIds) hiddenUserIds.add(id);

    const visibleFriends = friends.filter(f => !blockedIds.has(String(f.user_id)));

    // Merge DM-only conversations (may include non-friends) with the visible
    // friends, hiding self, friends, blocked/pending ids and duplicates.
    const dmOnly = [];
    const seenDmIds = new Set();
    for (const ch of channels) {
        const rid = ch?.recipient?.id || ch?.recipient_id;
        if (!rid) continue;
        const uid = String(rid);
        if (uid === selfId) continue;
        if (friendUserIds.has(uid)) continue;
        if (hiddenUserIds.has(uid)) continue;
        if (seenDmIds.has(uid)) continue;
        seenDmIds.add(uid);
        dmOnly.push({
            user_id: rid,
            username: ch?.recipient?.username,
            status: 'dm',
            channel_id: ch?.id,
        });
    }

    return {
        pendingIncoming,
        pendingOutgoing,
        friends,
        blocked,
        uniqueRelationships,
        blockedIds,
        friendUserIds,
        hiddenUserIds,
        visibleFriends,
        dmOnly,
        directMessages: [...visibleFriends, ...dmOnly],
    };
}

/**
 * Bounded LRU lookup shared by the memoized helpers in this module.
 */
function _memoDerive(cache, cap, key, compute) {
    if (cache.has(key)) {
        const value = cache.get(key);
        cache.delete(key);
        cache.set(key, value);
        return value;
    }
    const value = compute();
    if (cache.size >= cap) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, value);
    return value;
}

/**
 * Return the derived sidebar model, recomputing only when the relevant inputs
 * change. Repeated renders over an unchanged roster share one model object.
 *
 * @param {Array<Object>} relationships - Raw relationship entries.
 * @param {Array<Object>} dmChannels - Raw DM channel entries.
 * @param {unknown} currentUserId - Resolved id of the current user.
 * @returns {Object} The derived model (see deriveFriendListModel).
 */
export function getFriendListModel(relationships, dmChannels, currentUserId) {
    const key = deriveFriendListFingerprint(relationships, dmChannels, currentUserId);
    return _memoDerive(friendListModelCache, FRIEND_LIST_MODEL_CACHE_CAP, key,
        () => deriveFriendListModel(relationships, dmChannels, currentUserId));
}

/**
 * Explicitly drop every cached model. Callers that replace the source arrays
 * wholesale (cache loads, full snapshots) can use this as a hard invalidation;
 * ordinary in-place presence edits stay correct through the shared entry
 * references held by the model.
 */
export function invalidateFriendListModel() {
    friendListModelCache.clear();
}

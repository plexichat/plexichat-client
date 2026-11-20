/**
 * Derived mentionable-user surface with bounded, version-keyed memoization.
 *
 * `MentionAutocomplete.getMentionableUsers()` (src/js/mentions.js) rebuilt a
 * deduplicated Map of every server member / DM participant on EVERY keystroke
 * of the @mention autocomplete. A busy channel with thousands of members paid
 * that O(all members) walk plus a fresh Map and a fresh object per user on each
 * distinct query, even though the roster almost never changes while a user is
 * typing an @mention.
 *
 * This module owns that derivation. It is keyed on a *state version*: a cheap
 * O(1) signature built from a monotonic generation (bumped on every gateway
 * state batch) plus the context/reference fields the projection reads. A
 * repeated read with an unchanged version returns the identical array with no
 * recomputation; any routed mutation bumps the generation and can never serve
 * a stale projection. The memo is a bounded LRU so a hostile/large roster
 * cannot grow it without limit, and `invalidateMentionableUsers()` gives
 * mutation sites an explicit way to drop every entry immediately.
 *
 * SECURITY: the dedup logic that used to live inline still runs on every miss.
 * Keys are stringified before entering the Map, so a member id of `"__proto__"`
 * cannot walk into Object.prototype, and the memo never stores caller-provided
 * objects as keys — only an immutable, collision-free signature string.
 * Memoization therefore never bypasses a check.
 */

/** How many distinct state versions are retained (LRU). */
export const MENTION_VIEW_CACHE_CAP = 8;

/** `version -> users` LRU. Map insertion order is the recency order. */
export const mentionViewCache = new Map();

/** Diagnostics counter for perf regression tests (number of real derivations). */
let _computations = 0;
export function getMentionViewStats() {
    return {
        computations: _computations,
        size: mentionViewCache.size,
        cap: MENTION_VIEW_CACHE_CAP,
    };
}
export function resetMentionViewStats() {
    _computations = 0;
}

/**
 * Monotonic state version. Every gateway state batch calls
 * {@link invalidateMentionableUsers} (wired in mentions.js), which bumps this
 * generation; a bulk/untracked local mutation can do the same explicitly. The
 * version key is therefore O(1) to compute — crucially cheaper than the O(all
 * members) derivation it guards — while a stale projection can never be
 * served.
 */
let _generation = 0;
export function getMentionViewGeneration() {
    return _generation;
}

/** Drop every memoized projection and advance the state version. */
export function invalidateMentionableUsers() {
    mentionViewCache.clear();
    _generation += 1;
}

/**
 * Stable, O(1) identity tag for a reference, via a WeakMap (no leak: entries are
 * held weakly). Two reads of the same live AppState array get the same tag; a
 * replaced array gets a fresh one.
 */
const _refIds = new WeakMap();
let _nextRefId = 1;
function refTag(obj) {
    if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return '0';
    let id = _refIds.get(obj);
    if (id === undefined) {
        id = _nextRefId;
        _nextRefId += 1;
        _refIds.set(obj, id);
    }
    return String(id);
}

function field(value) {
    return String(value == null ? '' : value).replace(/[|]/g, '?');
}

/**
 * Version the relevant state: a cheap signature of exactly the inputs the
 * projection reads, built from the generation plus a few O(1) context/reference
 * fields. In-place roster edits are covered by the generation bump on every
 * state batch; wholesale replacements and channel switches are covered by the
 * reference/length/scalar fields below.
 *
 * @param {object} state
 * @returns {string}
 */
export function mentionStateVersion(state = {}) {
    const members = Array.isArray(state.membersForServer) ? state.membersForServer : [];
    const conversations = Array.isArray(state.conversations) ? state.conversations : [];
    return [
        _generation,
        field(state.currentServerId),
        field(state.currentChannelId),
        field(state.channelType),
        field(state.currentUserId),
        refTag(state.currentChannel),
        refTag(members) + ':' + members.length,
        refTag(conversations) + ':' + conversations.length,
    ].join('|');
}

/**
 * Pure projection, equivalent to the inline body previously in
 * `MentionAutocomplete.getMentionableUsers()`.
 *
 * @param {object} state
 * @returns {Array<{id: string, username: string, avatar_url: *}>}
 */
export function deriveMentionableUsers(state = {}) {
    const usersMap = new Map();
    const serverId = state.currentServerId;
    const channelId = state.currentChannelId;
    const channelType = state.channelType;
    const channel = state.currentChannel;

    const addUser = (user) => {
        if (!user) return;
        const id = String(user.id || user.user_id);
        if (!id || id === 'undefined' || usersMap.has(id)) return;
        usersMap.set(id, {
            id,
            username: user.username || user.display_name || `User ${id}`,
            avatar_url: user.avatar_url,
        });
    };

    // 1. Server members.
    if (serverId) {
        const members = Array.isArray(state.membersForServer) ? state.membersForServer : [];
        for (const member of members) addUser(member);
    }

    // 2. DM / group-DM participants (a text channel with no server is a DM).
    const isDMContext = channelType === 'dm' || channelType === 'group_dm'
        || (!serverId && channelType === 'text');
    if (isDMContext && channel) {
        if (channel.recipient) addUser(channel.recipient);
        if (channel.participants) {
            for (const p of channel.participants) addUser(p);
        }
        const conversations = Array.isArray(state.conversations) ? state.conversations : [];
        const conv = conversations.find(c => String(c?.id) === String(channelId));
        if (conv?.participants) {
            for (const p of conv.participants) addUser(p);
        }
    }

    // 4. Never mention yourself.
    const currentUserId = String(state.currentUserId);
    if (currentUserId) usersMap.delete(currentUserId);

    return Array.from(usersMap.values());
}

/**
 * Return the derived mentionable-user list for `state`, recomputing only when
 * the state version changes. The returned array is immutable by contract —
 * callers must read it, not mutate it.
 *
 * @param {object} state
 * @returns {Array<{id: string, username: string, avatar_url: *}>}
 */
export function getMentionableUsersView(state = {}) {
    const version = mentionStateVersion(state);
    const cached = mentionViewCache.get(version);
    if (cached !== undefined) {
        // Refresh LRU recency without touching the (immutable) value.
        mentionViewCache.delete(version);
        mentionViewCache.set(version, cached);
        return cached;
    }

    _computations += 1;
    const users = deriveMentionableUsers(state);
    mentionViewCache.set(version, users);
    while (mentionViewCache.size > MENTION_VIEW_CACHE_CAP) {
        mentionViewCache.delete(mentionViewCache.keys().next().value);
    }
    return users;
}

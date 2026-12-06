/**
 * Per-row render derivations for the server member sidebar.
 *
 * `createMemberItem()` in members.js rebuilds one node per visible member on
 * every presence / relationship burst and on every live-update pass. For each
 * row it re-derives the same handful of values from the same primitive inputs:
 * the whitelisted presence token, the avatar initials (then escaped), the
 * escaped display name and the sanitized avatar colour. Those derivations are
 * pure in their inputs, so the whole derived row is memoized here in one
 * bounded LRU cache keyed by all of those inputs.
 *
 * The cache stores only an *already-validated* row: the presence whitelist,
 * the initials/markup filter, the HTML escaper and the CSS-colour allowlist
 * all still execute on every miss, so memoization never bypasses a guard. The
 * key includes every input that affects the result (and the presence value's
 * type, so a crafted non-string cannot borrow a string token's entry), so a
 * changed input can never return stale data. A fixed entry cap keeps a hostile
 * roster from growing memory without bound, and least-recently-used eviction
 * lets the small set of hot rows keep hitting.
 *
 * The avatar colour *seed* (getAvatarColor) is deliberately called by the
 * caller and passed in as `rawColor`, not looked up here: it is palette-aware,
 * and keying on its raw result means a palette change produces a new key
 * instead of a stale cached colour.
 *
 * @module ui/member-render-safety
 */

// Statically imported so a replaced `window.escapeHtml` / bridge cannot
// re-open an XSS sink on a cache miss. The guards run in full on every miss;
// only their validated results are ever stored.
import { escapeHtml, sanitizeCssColor } from './sanitize.js';

/** Presence states the stylesheet defines a `.presence-dot.<state>` rule for. */
const PRESENCE_STATUSES = new Set(['online', 'idle', 'dnd', 'offline']);

/** Hard entry cap for the derived-row memo. */
export const MEMBER_RENDER_CACHE_CAP = 256;

/** The bounded LRU cache of fully-derived, already-validated member rows. */
export const memberRowCache = new Map();

/**
 * Bounded LRU memoizer. `cache` is a Map used as an insertion-ordered LRU:
 * hits refresh recency, misses evict the least-recently-used entry at the cap.
 * `compute` is called only on a miss and its (already-validated) result is
 * cached. `key` must encode every input that affects the result.
 */
export function memoDerive(cache, cap, key, compute) {
    if (cache.has(key)) {
        const value = cache.get(key);
        // Refresh recency without changing the (immutable) cached value.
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

function _stringKey(value) {
    return String(value == null ? '' : value);
}

// Length-prefixed parts make the composite key unambiguous without the cost
// of JSON.stringify on every render (this is a hot path): a value containing
// any delimiter cannot collide with a neighbouring part's boundary.
function _keyPart(value) {
    const s = _stringKey(value);
    return `${s.length}:${s}`;
}

/**
 * Map a server-reported presence value onto a known dot class. Unknown or
 * crafted values ("online hidden", 'online" style="...') degrade to 'offline'.
 * Kept as the single whitelist source of truth for the non-hot profile paths.
 * @param {unknown} status
 * @returns {string} one of PRESENCE_STATUSES or 'offline'
 */
export function normalizePresenceStatus(status) {
    return PRESENCE_STATUSES.has(status) ? status : 'offline';
}

/**
 * Accessible name for the avatar presence dot in a member row. The dot is an
 * otherwise empty <span> whose state is carried only by colour (plus a CSS
 * shape cue), so assistive tech announces nothing. Derive the text alternative
 * solely from the already-allowlisted presence class, never from raw input.
 * @param {string} status one of PRESENCE_STATUSES
 * @returns {string} readable status label
 */
export function presenceDotLabel(status) {
    switch (status) {
        case 'online': return 'Online';
        case 'idle': return 'Idle';
        case 'dnd': return 'Do Not Disturb';
        default: return 'Offline';
    }
}

/**
 * Derive (with guards) the escaped / validated values a member row needs.
 * Memoized as one row per distinct (displayName, status, rawColor) triple so a
 * burst of re-renders over an unchanged roster computes each row once.
 *
 * @param {unknown} displayName raw name (escaped for the text position)
 * @param {unknown} status raw presence status (whitelisted)
 * @param {unknown} rawColor already-resolved avatar colour seed (sanitized)
 * @returns {{presenceClass: string, initials: string, name: string, avatarColor: string}}
 *   a frozen row of already-validated strings safe to interpolate into markup
 */
export function safeMemberRow(displayName, status, rawColor) {
    // Include the presence value's type: PRESENCE_STATUSES.has() tests identity
    // with a string token, so a crafted object whose toString() yields "online"
    // must not collide with the genuine string "online" key.
    const statusKey = typeof status === 'string' ? `s${status}` : `x${_stringKey(status)}`;
    const key = _keyPart(displayName) + _keyPart(statusKey) + _keyPart(rawColor);
    return memoDerive(memberRowCache, MEMBER_RENDER_CACHE_CAP, key, () => {
        const name = _stringKey(displayName);
        const initials = typeof getAvatarInitials === 'function'
            ? getAvatarInitials(name)
            : name.charAt(0).toUpperCase();
        return Object.freeze({
            presenceClass: PRESENCE_STATUSES.has(status) ? status : 'offline',
            initials: escapeHtml(String(initials == null ? '' : initials)),
            name: escapeHtml(name),
            avatarColor: sanitizeCssColor(_stringKey(rawColor)),
        });
    });
}

/** Test/maintenance helper: drop all member render memo entries. */
export function clearMemberRenderCaches() {
    memberRowCache.clear();
}

/**
 * Helpers that stop server-provided values from reaching markup or CSS
 * unvalidated.
 *
 * Friend and relationship records come from the API, so fields such as
 * ``presence.status`` are attacker-influenced strings when a peer controls
 * their own presence. They are interpolated into class names and inline
 * styles, where HTML escaping is not enough: a value such as
 * ``online" style="background:url(...)`` would escape the attribute. These
 * helpers whitelist instead of escape.
 *
 * The friends sidebar rebuilds one row per relationship on every
 * relationship/presence burst (and on live-update passes), so the same handful
 * of ids, names and avatar URLs are normalised, escaped and parsed over and
 * over. The pure derivations below are memoized in bounded LRU caches. Each
 * cache stores only an *already-validated* value: the presence whitelist, the
 * digit filter, the non-markup initials filter, the HTML escaper and the URL
 * protocol allowlist all still execute on every miss, so memoization never
 * bypasses a guard. Keys include every relevant input (for URLs, the base
 * origin as well as the raw value), so a changed input can never return a
 * stale result.
 *
 * @module friends/lists/render-safety
 */

// Renderers must not read the mutable `window.escapeHtml` / `window.escapeAttribute`
// bridges installed by ui/index.js. Those bridges are plain writable globals:
// a DOM-clobbered name, a third-party script, or a load order where the UI barrel
// has not run can replace them with an identity function (or remove them), which
// turns every `innerHTML` template fed by safeHtmlText()/safeInitials() into a
// stored-XSS sink for attacker-controlled friend names and request messages.
// Escape with the statically imported canonical helpers instead; these cannot be
// rebound by page code regardless of load order.
import { escapeHtml } from '../../ui/sanitize.js';

/** Presence states the stylesheet defines a `.presence-dot.<state>` rule for. */
const PRESENCE_STATES = new Set(['online', 'idle', 'dnd', 'offline', 'invisible']);

/** Schemes an avatar URL may use after resolution (same gate as before). */
const AVATAR_URL_SCHEMES = new Set(['http:', 'https:']);

/**
 * Bounded memoization shared by the per-row derivations. A fixed entry cap
 * keeps a hostile roster from growing memory without limit, while evicting
 * least-recently-used entries lets the small set of hot rows keep hitting.
 */
export const RENDER_SAFETY_CACHE_CAP = 256;
export const presenceCache = new Map();
export const userIdNumberCache = new Map();
export const initialsCache = new Map();
export const htmlTextCache = new Map();
export const avatarUrlCache = new Map();

function _memoDerive(cache, cap, key, compute) {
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

/**
 * Map a server-reported presence value onto a known state.
 * @param {unknown} status
 * @returns {string} one of PRESENCE_STATES
 */
export function safePresence(status) {
    const value = String(status == null ? '' : status).trim().toLowerCase();
    return _memoDerive(presenceCache, RENDER_SAFETY_CACHE_CAP, value, () =>
        PRESENCE_STATES.has(value) ? value : 'offline');
}

/**
 * Reduce a user id to the index the avatar palette expects.
 *
 * A 64-bit snowflake is past Number's exact range, so coercing the id picked
 * the palette entry from a rounded value (two ids one apart could collide).
 * The last nine decimal digits are always exact, and the palette only needs a
 * stable, non-negative index. Non-numeric input falls back to 0.
 * @param {unknown} userId
 * @returns {number}
 */
export function safeUserIdNumber(userId) {
    const key = String(userId ?? '');
    return _memoDerive(userIdNumberCache, RENDER_SAFETY_CACHE_CAP, key, () => {
        const digits = key.replace(/\D/g, '');
        return digits ? Number(digits.slice(-9)) : 0;
    });
}

/**
 * Avatar background colour for a user id.
 *
 * Deliberately not memoized here: it delegates to getAvatarColor, whose own
 * bounded cache already keys on the active palette. Caching by user id alone
 * could otherwise serve a stale colour after a capability update.
 * @param {unknown} userId
 * @returns {string}
 */
export function safeAvatarColor(userId) {
    const id = safeUserIdNumber(userId);
    return typeof getAvatarColor === 'function' ? getAvatarColor(id) : '#5865f2';
}

/**
 * Initials for an avatar, escaped for HTML text position.
 * @param {string} displayName
 * @returns {string}
 */
export function safeInitials(displayName) {
    const key = String(displayName == null ? '' : displayName);
    return _memoDerive(initialsCache, RENDER_SAFETY_CACHE_CAP, key, () => {
        const initials = typeof getAvatarInitials === 'function'
            ? getAvatarInitials(key)
            : key.charAt(0).toUpperCase();
        return escapeHtml(String(initials == null ? '' : initials));
    });
}

/**
 * Escape a server-provided string once per distinct value for HTML text
 * positions. The escaping itself still runs on every cache miss, so hostile
 * values are escaped exactly as before the memo was added.
 * @param {unknown} value
 * @returns {string}
 */
export function safeHtmlText(value) {
    const key = String(value == null ? '' : value);
    return _memoDerive(htmlTextCache, RENDER_SAFETY_CACHE_CAP, key, () =>
        escapeHtml(key));
}

/**
 * Resolve a server-provided avatar URL for a CSS `url("...")` value.
 *
 * Blocked rows used to parse each avatar_url inline on every render. URL
 * resolution is comparatively expensive and the result is stable for a given
 * (raw url, base origin) pair, so it is memoized. The guards that used to live
 * inline still run on every miss: only http/https survive resolution and
 * double quotes are percent-encoded so the value cannot break out of the CSS
 * string. Returns null for empty, unparseable or disallowed values.
 *
 * @param {unknown} rawUrl
 * @param {string} [base] base used to resolve relative URLs (document origin)
 * @returns {string|null} an escaped, allowlisted href or null
 */
export function safeAvatarUrl(rawUrl, base) {
    if (!rawUrl) return null;
    const origin = String(base == null ? '' : base);
    const key = `${origin}\u0000${String(rawUrl)}`;
    return _memoDerive(avatarUrlCache, RENDER_SAFETY_CACHE_CAP, key, () => {
        // The WHATWG URL parser strips ASCII tab/LF/CR before resolving a URL,
        // so a value like "/\t/evil.example/a.png" looks like a safe relative
        // path here but resolves to the off-site authority "//evil.example".
        // For special URLs a backslash is a slash as well, so a leading pair of
        // "/" and "\" is an authority too. Sibling gates (ui/sanitize.js,
        // suite/shared/url-guard.js, join.js, modules/messages/*) refuse all of
        // these shapes; apply the same rule before `new URL()` so an
        // attacker-controlled avatar_url cannot load a remote resource in a
        // CSS url("...") sink. Char codes avoid a no-control-regex lint hit.
        const raw = String(rawUrl).trim();
        for (let i = 0; i < raw.length; i += 1) {
            const code = raw.charCodeAt(i);
            if (code <= 0x1f || code === 0x7f) return null;
        }
        if (/^[\\/]{2}/.test(raw)) return null;
        try {
            const resolved = new URL(raw, origin || undefined);
            if (!AVATAR_URL_SCHEMES.has(resolved.protocol)) return null;
            return resolved.href.replace(/"/g, '%22');
        } catch {
            return null;
        }
    });
}

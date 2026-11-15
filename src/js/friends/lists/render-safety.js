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
 * @module friends/lists/render-safety
 */

/** Presence states the stylesheet defines a `.presence-dot.<state>` rule for. */
const PRESENCE_STATES = new Set(['online', 'idle', 'dnd', 'offline', 'invisible']);

/**
 * Map a server-reported presence value onto a known state.
 * @param {unknown} status
 * @returns {string} one of PRESENCE_STATES
 */
export function safePresence(status) {
    const value = String(status == null ? '' : status).trim().toLowerCase();
    return PRESENCE_STATES.has(value) ? value : 'offline';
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
    const digits = String(userId ?? '').replace(/\D/g, '');
    return digits ? Number(digits.slice(-9)) : 0;
}

/**
 * Avatar background colour for a user id.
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
    const name = String(displayName == null ? '' : displayName);
    const initials = typeof getAvatarInitials === 'function'
        ? getAvatarInitials(name)
        : name.charAt(0).toUpperCase();
    return window.escapeHtml(String(initials == null ? '' : initials));
}

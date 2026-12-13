/**
 * Custom-status expiry scheduling.
 *
 * A custom status may carry an absolute expiry (epoch milliseconds). The
 * server reaps expired rows on read and omits them from presence payloads,
 * but a client that is already displaying the status must clear it at the
 * expiry instant too, without waiting for a reload or a new presence event.
 *
 * One timer is kept per user id: a newer presence event for the same user
 * replaces the pending one, so a stale timer can never clear a status that
 * was renewed in the meantime.
 *
 * @module presence-expiry
 */

// Browsers (and Node) clamp setTimeout delays to a signed 32-bit integer;
// anything larger fires immediately. A status may live at most 7 days, well
// under this ceiling, but clamp defensively so a malformed cached value
// cannot turn into a busy loop.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** @type {Map<string, {timer: any, clear: Function}>} */
const timers = new Map();

/**
 * Whether an expiry timestamp is in the past.
 * @param {number|string|null|undefined} expiresAt - Epoch milliseconds
 * @param {number} [now] - Current epoch milliseconds
 * @returns {boolean}
 */
export function isCustomStatusExpired(expiresAt, now = Date.now()) {
    const at = Number(expiresAt);
    if (!Number.isFinite(at) || at <= 0) return false;
    return at <= now;
}

/**
 * Cancel the pending expiry timer for a user, if any.
 * @param {string|number} userId
 */
export function clearPresenceExpiry(userId) {
    const key = String(userId);
    const entry = timers.get(key);
    if (entry !== undefined) {
        entry.clear(entry.timer);
        timers.delete(key);
    }
}

/**
 * Schedule (or replace) the expiry callback for a user's custom status.
 *
 * The callback fires once at the expiry instant (or on the next tick when
 * the instant has already passed) and is never invoked if the timer is
 * replaced or cleared first.
 *
 * @param {string|number} userId
 * @param {number|string|null|undefined} expiresAt - Epoch milliseconds
 * @param {Function} onExpire - Called when the status expires
 * @param {{now?: Function, setTimeout?: Function, clearTimeout?: Function}} [options]
 *   Injection points for tests; production callers pass none.
 * @returns {boolean} True when a timer was scheduled
 */
export function schedulePresenceExpiry(userId, expiresAt, onExpire, options = {}) {
    const key = String(userId);
    const now = typeof options.now === 'function' ? options.now() : Date.now();
    const setTimer = options.setTimeout || setTimeout;
    const clearTimer = options.clearTimeout || clearTimeout;

    clearPresenceExpiry(key);
    const at = Number(expiresAt);
    if (!Number.isFinite(at) || at <= 0) return false;

    const delay = Math.min(Math.max(at - now, 0), MAX_TIMEOUT_MS);
    const timer = setTimer(() => {
        timers.delete(key);
        if (typeof onExpire === 'function') onExpire();
    }, delay);
    // Node timers keep the process alive; in tests and module scripts they
    // must not. Browser timer ids are plain numbers without unref.
    if (timer && typeof timer.unref === 'function') timer.unref();
    timers.set(key, { timer, clear: clearTimer });
    return true;
}

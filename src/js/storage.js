/**
 * @fileoverview Storage helpers that never throw.
 *
 * Web storage can be unavailable: private browsing, storage disabled by
 * policy, a zero quota, or an embedded webview. Callers fall back to their
 * documented default instead of throwing out of an init function and leaving
 * the rest of the surface unwired.
 *
 * @module storage
 */

/**
 * Read a localStorage value, returning `fallback` when the key is missing or
 * storage is unavailable.
 * @param {string} key
 * @param {string|null} [fallback=null]
 * @returns {string|null}
 */
export function readStorage(key, fallback = null) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch {
        return fallback;
    }
}

/**
 * Write a localStorage value, ignoring blocked-storage and quota errors.
 * @param {string} key
 * @param {string|number|boolean} value
 */
export function writeStorage(key, value) {
    try {
        localStorage.setItem(key, String(value));
    } catch {
        // Session state stays correct; persistence is best-effort.
    }
}

/**
 * Remove a localStorage key, ignoring blocked-storage errors.
 * @param {string} key
 */
export function removeStorage(key) {
    try {
        localStorage.removeItem(key);
    } catch {
        // See writeStorage.
    }
}

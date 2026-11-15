/**
 * Settings Module - Local storage helpers
 * @module settings/storage
 *
 * Settings panels read their initial control state from localStorage. That
 * access can throw (private mode, storage disabled by policy, zero quota) and
 * it used to abort setupTheme()/setupSessionSettings() part-way through, so
 * every control declared after the failing read was left unwired and the panel
 * silently did nothing. These helpers keep a storage failure local: the
 * control falls back to its default and the cloud value still applies.
 */

/**
 * Read a localStorage value, returning `fallback` when the key is missing or
 * storage is unavailable.
 * @param {string} key
 * @param {string|null} [fallback=null]
 * @returns {string|null}
 */
export function readLocalSetting(key, fallback = null) {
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
export function writeLocalSetting(key, value) {
    try {
        localStorage.setItem(key, String(value));
    } catch {
        // The control already shows the new value and the cloud write is
        // authoritative, so a refused local mirror must not break the handler.
    }
}

/**
 * Remove a localStorage key, ignoring blocked-storage errors.
 * @param {string} key
 */
export function removeLocalSetting(key) {
    try {
        localStorage.removeItem(key);
    } catch {
        // See writeLocalSetting.
    }
}

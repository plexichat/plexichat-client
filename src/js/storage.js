/**
 * @fileoverview Storage helpers that never throw.
 *
 * Web storage can be unavailable: private browsing, storage disabled by
 * policy, a zero quota, or an embedded webview. Callers fall back to their
 * documented default instead of throwing out of an init function and leaving
 * the rest of the surface unwired.
 *
 * Every helper here fails closed: a refused write also removes the key so a
 * stale value can never look current, and oversized values are rejected before
 * they reach storage.
 *
 * @module storage
 */

/** Hard bound on the UTF-16 length of any single stored string. */
export const MAX_STORED_VALUE_LENGTH = 256 * 1024;

/**
 * Normalize a value for storage, returning null when it is unsafe to store.
 * @param {string} key
 * @param {string|number|boolean} value
 * @returns {string|null}
 */
function _storedText(key, value) {
  if (typeof key !== 'string' || !key) return null;
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return null;
  const text = String(value);
  return text.length <= MAX_STORED_VALUE_LENGTH ? text : null;
}

/**
 * Read a localStorage value, returning `fallback` when the key is missing,
 * oversized, or storage is unavailable.
 * @param {string} key
 * @param {string|null} [fallback=null]
 * @returns {string|null}
 */
export function readStorage(key, fallback = null) {
    try {
        const value = localStorage.getItem(key);
        if (value === null) return fallback;
        if (value.length > MAX_STORED_VALUE_LENGTH) {
            localStorage.removeItem(key);
            return fallback;
        }
        return value;
    } catch {
        return fallback;
    }
}

/**
 * Write a localStorage value. Returns true only when the value was stored;
 * on refusal the key is removed so a stale value cannot be mistaken for a
 * persisted one.
 * @param {string} key
 * @param {string|number|boolean} value
 * @returns {boolean}
 */
export function writeStorage(key, value) {
    const text = _storedText(key, value);
    if (text === null) return false;
    try {
        localStorage.setItem(key, text);
        return true;
    } catch {
        try { localStorage.removeItem(key); } catch {}
        return false;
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

/**
 * Read a sessionStorage value, returning `fallback` when the key is missing,
 * oversized, or storage is unavailable.
 * @param {string} key
 * @param {string|null} [fallback=null]
 * @returns {string|null}
 */
export function readSessionStorage(key, fallback = null) {
    try {
        const value = sessionStorage.getItem(key);
        if (value === null) return fallback;
        if (value.length > MAX_STORED_VALUE_LENGTH) {
            sessionStorage.removeItem(key);
            return fallback;
        }
        return value;
    } catch {
        return fallback;
    }
}

/**
 * Write a sessionStorage value and report whether it was stored. Callers that
 * cannot finish without the value (a PKCE verifier, say) need the answer.
 * @param {string} key
 * @param {string|number|boolean} value
 * @returns {boolean} true when the value was written
 */
export function writeSessionStorage(key, value) {
    const text = _storedText(key, value);
    if (text === null) return false;
    try {
        sessionStorage.setItem(key, text);
        return true;
    } catch {
        try { sessionStorage.removeItem(key); } catch {}
        return false;
    }
}

/**
 * Remove a sessionStorage key, ignoring blocked-storage errors.
 * @param {string} key
 */
export function removeSessionStorage(key) {
    try {
        sessionStorage.removeItem(key);
    } catch {
        // See writeStorage.
    }
}

/**
 * Read and validate a JSON value from localStorage. Any parse failure,
 * validator rejection, or oversized payload removes the key and returns the
 * fallback, so malformed persisted state can never reach application code.
 * @param {string} key
 * @param {(value: *) => boolean} [validator]
 * @param {*} [fallback=null]
 * @returns {*}
 */
export const readJsonStorage = (key, validator, fallback = null) => {
    const raw = readStorage(key);
    if (raw === null) return fallback;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        removeStorage(key);
        return fallback;
    }
    if (typeof validator === 'function' && !validator(parsed)) {
        removeStorage(key);
        return fallback;
    }
    return parsed;
};

/**
 * Serialize and store a JSON value, refusing values that are too large or
 * rejected by the validator.
 * @param {string} key
 * @param {*} value
 * @param {(value: *) => boolean} [validator]
 * @returns {boolean}
 */
export const writeJsonStorage = (key, value, validator = null) => {
    if (typeof validator === 'function' && !validator(value)) return false;
    let raw;
    try {
        raw = JSON.stringify(value);
    } catch {
        return false;
    }
    if (typeof raw !== 'string' || raw.length > MAX_STORED_VALUE_LENGTH) return false;
    return writeStorage(key, raw);
};

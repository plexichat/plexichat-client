/**
 * @fileoverview Storage helpers that never throw.
 *
 * Web storage can be unavailable: private browsing, storage disabled by
 * policy, a zero quota, or an embedded webview. Callers fall back to their
 * documented default instead of throwing out of an init function and leaving
 * the rest of the surface unwired.
 *
 * Every helper here fails closed: a refused write also removes the key so a
 * stale value can never look current, oversized values and unsafe keys are
 * rejected before they reach storage, and caller-supplied validators can never
 * throw out of a helper. JSON payloads carrying prototype-pollution keys are
 * rejected at the boundary rather than handed to application code.
 *
 * @module storage
 */

/** Hard bound on the UTF-16 length of any single stored string. */
export const MAX_STORED_VALUE_LENGTH = 256 * 1024;

/**
 * Only non-empty string keys are accepted. Web Storage's implicit coercion
 * would otherwise let an object key target an unrelated (even sensitive) key.
 * @param {*} key
 * @returns {boolean}
 */
function _isValidKey(key) {
  return typeof key === 'string' && key.length > 0;
}

/**
 * Normalize a value for storage, returning null when it is unsafe to store.
 * @param {string} key
 * @param {string|number|boolean} value
 * @returns {string|null}
 */
function _storedText(key, value) {
  if (!_isValidKey(key)) return null;
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return null;
  const text = String(value);
  return text.length <= MAX_STORED_VALUE_LENGTH ? text : null;
}

/**
 * Detect JSON-derived values whose own keys could poison a prototype when the
 * parsed value is later spread or `Object.assign`-ed into application state.
 * `JSON.parse` keeps `__proto__` as an ordinary own property, so a stored
 * payload like `{"__proto__":{"role":"admin"}}` survives parsing and only
 * becomes dangerous at the merge. Reject it at the storage boundary instead.
 * @param {*} value
 * @param {Set<*>} [seen]
 * @returns {boolean}
 */
function _hasUnsafeJsonKeys(value, seen = new Set()) {
  if (value === null || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (key === '__proto__') return true;
    if ((key === 'constructor' || key === 'prototype') && child !== null && typeof child === 'object') return true;
    if (_hasUnsafeJsonKeys(child, seen)) return true;
  }
  return false;
}

/**
 * Read a localStorage value, returning `fallback` when the key is invalid,
 * missing, oversized, or storage is unavailable.
 * @param {string} key
 * @param {string|null} [fallback=null]
 * @returns {string|null}
 */
export function readStorage(key, fallback = null) {
    if (!_isValidKey(key)) return fallback;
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
    if (!_isValidKey(key)) return;
    try {
        localStorage.removeItem(key);
    } catch {
        // See writeStorage.
    }
}

/**
 * Read a sessionStorage value, returning `fallback` when the key is invalid,
 * missing, oversized, or storage is unavailable.
 * @param {string} key
 * @param {string|null} [fallback=null]
 * @returns {string|null}
 */
export function readSessionStorage(key, fallback = null) {
    if (!_isValidKey(key)) return fallback;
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
    if (!_isValidKey(key)) return;
    try {
        sessionStorage.removeItem(key);
    } catch {
        // See writeStorage.
    }
}

/**
 * Read and validate a JSON value from localStorage. Any parse failure,
 * validator rejection (including a validator that throws), prototype-pollution
 * keys, or oversized payload removes the key and returns the fallback, so
 * malformed persisted state can never reach application code. This helper
 * never throws even when the caller's validator is itself buggy.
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
    if (_hasUnsafeJsonKeys(parsed)) {
        removeStorage(key);
        return fallback;
    }
    if (typeof validator === 'function') {
        let accepted;
        try {
            accepted = !!validator(parsed);
        } catch {
            accepted = false;
        }
        if (!accepted) {
            removeStorage(key);
            return fallback;
        }
    }
    return parsed;
};

/**
 * Serialize and store a JSON value, refusing values that are too large, carry
 * prototype-pollution keys, or are rejected by a validator that throws. Any
 * refusal removes the key so a stale value cannot look current.
 * @param {string} key
 * @param {*} value
 * @param {(value: *) => boolean} [validator]
 * @returns {boolean}
 */
export const writeJsonStorage = (key, value, validator = null) => {
    const refuse = () => {
        removeStorage(key);
        return false;
    };
    if (!_isValidKey(key)) return false;
    if (_hasUnsafeJsonKeys(value)) return refuse();
    if (typeof validator === 'function') {
        let accepted;
        try {
            accepted = !!validator(value);
        } catch {
            accepted = false;
        }
        if (!accepted) return refuse();
    }
    let raw;
    try {
        raw = JSON.stringify(value);
    } catch {
        return refuse();
    }
    if (typeof raw !== 'string' || raw.length > MAX_STORED_VALUE_LENGTH) return refuse();
    return writeStorage(key, raw);
};

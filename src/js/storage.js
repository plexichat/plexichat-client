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
 * Bounded LRU memo for guarded JSON reads from localStorage.
 *
 * A single user action can read and parse the same key more than once (channel
 * selection reads `plexichat-recent-dms` before and after updating it, 300ms
 * apart). Each read pays for a `localStorage.getItem` plus a full `JSON.parse`
 * even though the stored value has not changed. The memo keeps a small set of
 * successfully parsed values so repeat reads become an in-memory lookup.
 *
 * Correctness properties:
 *  - Bounded: at most JSON_READ_CACHE_CAP entries; least-recently-used eviction.
 *  - Writes/removes of a key invalidate every cached entry for that key, so a
 *    read after a write always sees the new value.
 *  - The memo key includes the signed-in account id. Switching accounts either
 *    misses the old entry or explicitly clears the cache, so one account's
 *    parsed snapshot can never be served to another.
 *  - Only the unvalidated parse path is memoized. Every guard (valid key, size
 *    limit, prototype-pollution scan, corrupt-payload removal) still runs on a
 *    miss, and a caller-supplied validator disables memoization entirely.
 *  - On a hit the top-level container is shallow-cloned, so a caller that
 *    pushes/splices the returned array cannot corrupt the cached value. Nested
 *    records are shared by reference and treated as immutable, matching the
 *    convention used by the API response cache.
 */
export const JSON_READ_CACHE_CAP = 64;
const _jsonReadCache = new Map(); // memoKey -> { key, value }
let _jsonReadScope = null;
export const jsonReadCacheStats = {
  hits: 0,
  misses: 0,
  invalidations: 0,
  accountClears: 0,
  /** Live number of memoized entries (bounded by JSON_READ_CACHE_CAP). */
  get size() { return _jsonReadCache.size; },
  /** Test/diagnostic hook: drop all memoized reads and reset counters. */
  reset() {
    _jsonReadCache.clear();
    _jsonReadScope = null;
    this.hits = 0;
    this.misses = 0;
    this.invalidations = 0;
    this.accountClears = 0;
  },
};
const MEMO_SCOPE_SEP = "\u0000";

/** Current account id, or '' when signed out/no window (node tests). */
function _storageAccountScope() {
  try {
    if (typeof window === "undefined" || !window.AppState) return "";
    const user = window.AppState.currentUser;
    return user && user.id != null ? String(user.id) : "";
  } catch {
    return "";
  }
}

/** Detect an account switch and drop all entries from the previous account. */
function _syncJsonReadScope() {
  const scope = _storageAccountScope();
  if (scope !== _jsonReadScope) {
    if (_jsonReadScope !== null && _jsonReadCache.size) {
      jsonReadCacheStats.accountClears += 1;
    }
    _jsonReadCache.clear();
    _jsonReadScope = scope;
  }
  return scope;
}

function _jsonMemoKey(scope, key) {
  return scope + MEMO_SCOPE_SEP + key;
}

function _invalidateJsonMemo(key) {
  if (!_isValidKey(key)) return;
  for (const [memoKey, entry] of _jsonReadCache) {
    if (entry.key === key) {
      _jsonReadCache.delete(memoKey);
      jsonReadCacheStats.invalidations += 1;
    }
  }
}

function _jsonMemoGet(memoKey) {
  const entry = _jsonReadCache.get(memoKey);
  if (entry === undefined) return null;
  // Recency promotion: Map iteration order is insertion order.
  _jsonReadCache.delete(memoKey);
  _jsonReadCache.set(memoKey, entry);
  jsonReadCacheStats.hits += 1;
  return entry;
}

function _jsonMemoSet(memoKey, key, value) {
  if (_jsonReadCache.has(memoKey)) _jsonReadCache.delete(memoKey);
  while (_jsonReadCache.size >= JSON_READ_CACHE_CAP) {
    const oldest = _jsonReadCache.keys().next().value;
    if (oldest === undefined) break;
    _jsonReadCache.delete(oldest);
  }
  _jsonReadCache.set(memoKey, { key, value });
}

/** Shallow clone so top-level mutation by a caller never changes cached data. */
function _cloneJsonResult(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice();
  const out = {};
  for (const k of Object.keys(value)) out[k] = value[k];
  return out;
}

// A change made in another tab is invisible to our write hooks; the browser's
// storage event is the cross-tab invalidation signal. Guarded so importing this
// module in a non-browser test context has no side effects.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  try {
    window.addEventListener("storage", (event) => {
      if (!event || event.key === null) {
        _jsonReadCache.clear(); // localStorage.clear() in the other tab
      } else {
        _invalidateJsonMemo(event.key);
      }
    });
  } catch {
    // A webview with a broken event target must not break storage helpers.
  }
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
    // The raw value for this key is changing: drop any memoized parse of it so
    // the next read cannot observe the previous snapshot.
    _invalidateJsonMemo(key);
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
    _invalidateJsonMemo(key);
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
/**
 * Guarded parse of a localStorage JSON value. Every guard runs on a miss;
 * successful unvalidated parses are memoized (bounded, account-scoped).
 * @returns {{ok: boolean, value: *}}
 */
function _readJsonStorageChecked(key, validator, fallback) {
    const raw = readStorage(key);
    if (raw === null) return { ok: false, value: fallback };
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        removeStorage(key);
        return { ok: false, value: fallback };
    }
    if (_hasUnsafeJsonKeys(parsed)) {
        removeStorage(key);
        return { ok: false, value: fallback };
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
            return { ok: false, value: fallback };
        }
    }
    return { ok: true, value: parsed };
}

export const readJsonStorage = (key, validator, fallback = null) => {
    // Validators may be stateful or caller-specific: keep the full guard chain
    // running on every validated read instead of memoizing its result.
    if (typeof validator === 'function') {
        return _readJsonStorageChecked(key, validator, fallback).value;
    }
    const scope = _syncJsonReadScope();
    const memoKey = _jsonMemoKey(scope, key);
    const hit = _jsonMemoGet(memoKey);
    if (hit) return _cloneJsonResult(hit.value);
    jsonReadCacheStats.misses += 1;
    const result = _readJsonStorageChecked(key, null, fallback);
    // Cache only successful parses. Fallbacks (missing/corrupt/refused) stay
    // caller-owned and are re-evaluated on the next read.
    if (result.ok && _isValidKey(key)) _jsonMemoSet(memoKey, key, result.value);
    return result.ok ? _cloneJsonResult(result.value) : result.value;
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

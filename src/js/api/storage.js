/**
 * @fileoverview Storage helpers that never throw: sessionStorage /
 * localStorage may be blocked (private mode, quota, embeds) but cookie and
 * in-memory authentication remain valid, so every access is guarded.
 *
 * Split out of core.js so both the request machinery and the cache
 * subsystem share one implementation.
 *
 * @module api/storage
 */

/**
 * Write to a Web-storage area, ignoring QuotaExceededError / SecurityError.
 * @param {Storage} storage
 * @param {string} key
 * @param {string} value
 */
function safeStorageSet(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage is optional; cookie and in-memory authentication remain valid.
  }
}

/**
 * Remove a key from a Web-storage area, ignoring blocked-storage errors.
 * @param {Storage} storage
 * @param {string} key
 */
function safeStorageRemove(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // Storage is optional; cleanup must not break logout or bootstrap.
  }
}

export { safeStorageSet, safeStorageRemove };

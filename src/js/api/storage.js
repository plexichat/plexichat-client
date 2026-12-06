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
  if (typeof key !== 'string' || !key) return false;
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return false;
  const text = String(value);
  if (text.length > 256 * 1024) return false;
  try {
    storage.setItem(key, text);
    return true;
  } catch {
    // Fail closed: a refused write must not leave a stale value behind.
    try { storage.removeItem(key); } catch {}
    return false;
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

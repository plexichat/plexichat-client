/**
 * @fileoverview Response-cache subsystem for the API client: in-memory TTL
 * cache, ETag bookkeeping, persistent localStorage snapshotting, and cache
 * invalidation/warming helpers.
 *
 * Split out of core.js (which re-exports everything here so existing
 * `from './core.js'` consumers keep working) to keep each API module under
 * 1000 lines. Only this module mutates `_saveTimeout`; core.js cancels a
 * scheduled save through {@link cancelScheduledPersistentSave}.
 *
 * @module api/cache
 */

import {
    safeStorageRemove,
} from './storage.js';
import { shallowClone } from './immutable.js';

/** @type {string} */
const cacheVersion = "1.1";

/** Clone counters — cheap shallow clones vs opt-in full clones (perf telemetry). */
const _cloneStats = { shallow: 0, deep: 0 };

/**
 * Hard bounds on the in-memory caches. A caller that drives many distinct
 * endpoints (or a rotating ETag server) otherwise grows them without limit.
 * The response cache is bounded by BOTH entry count and approximate bytes so
 * a handful of huge snapshots cannot pin the tab under the entry cap, and it
 * evicts least-recently-used first (a read moves an entry to the MRU end).
 */
export const MAX_CACHE_ENTRIES = 500;

/** Bounds on the localStorage snapshot restored on the next page load. */
export const MAX_PERSISTED_CACHE_BYTES = 512 * 1024;
export const MAX_PERSISTED_ENTRY_BYTES = 64 * 1024;
export const MAX_CACHE_BYTES = 4 * 1024 * 1024;
/**
 * ETags are server-supplied strings stored in a bounded-by-count map. Without
 * a per-value cap a single hostile/broken server sending multi-megabyte ETag
 * headers could still pin unbounded memory across the MAX_CACHE_ENTRIES slots.
 */
export const MAX_ETAG_CHARS = 1024;
/**
 * Last-resort TTL used when configuration or a caller supplies a non-numeric
 * value. It is a plain constant (not looked up on `_cacheTTL`) so a polluted
 * prototype can never turn it into a never-expiring or non-expiring entry.
 */
const DEFAULT_TTL_MS = 60000;
/**
 * Largest TTL the cache will honour. The longest value the client itself uses
 * is /version (10 min), so nothing legitimate needs more. A merely finite TTL
 * is not enough: `configureCacheTTL` is a public runtime hook and its config
 * can come from server-supplied data, so a poisoned numeric value such as 1e12
 * would pin `/users/@me` (and the other short auth-sensitive F9 entries) for
 * decades. A rolled/expired cookie would then keep being served a stale body
 * and the 401 would be deferred indefinitely. Treat an out-of-range numeric
 * TTL exactly like the non-numeric / Infinity values already rejected: as an
 * invalid configuration the cache refuses to honour.
 */
export const MAX_TTL_MS = 10 * 60 * 1000;
const _limits = { entries: MAX_CACHE_ENTRIES, bytes: MAX_CACHE_BYTES };
const _evictionStats = { lru: 0, expired: 0, bytes: 0 };

/** True only for a TTL the cache can actually honour (finite, positive, bounded ms). */
function _isValidTtl(value) {
    return Number.isFinite(value) && value > 0 && value <= MAX_TTL_MS;
}

/** Adjust bounds at runtime (tests / low-memory devices). */
export function configureCacheLimits({ entries, bytes } = {}) {
    if (Number.isFinite(entries) && entries > 0) _limits.entries = Math.floor(entries);
    if (Number.isFinite(bytes) && bytes > 0) _limits.bytes = Math.floor(bytes);
    _trimCache();
}

/** Rough UTF-16 footprint of a cached value (strings are 2 bytes/char). */
function _estimateSize(data) {
    try {
        return JSON.stringify(data).length * 2;
    } catch {
        return 256;
    }
}

/**
 * In-memory cache with TTL
 * @type {Map<string, {data: *, expires: number}>}
 */
const _cache = new Map();

/**
 * Cache TTL configuration per endpoint pattern
 * @type {Object.<string, number>}
 */
/**
 * TTLs for auth-sensitive caches are deliberately short (F9): a valid
 * HttpOnly cookie can silently expire (rolling-cookie re-issue happens only
 * on successful cookie-auth + 2xx responses via
 * AuthenticationMiddleware._rolling_cookie_send_wrapper) while the client
 * would otherwise keep serving up-to-5-minute-old GETs from RAM or 10-minute
 * persistent storage, deferring the 401 until the next mutation.
 */
const _cacheTTL = {
    "/users/@me": 60000,
    "/users/@me/features": 60000,
    "/users/@me/settings": 60000,
    "/servers": 60000,
    "/servers/": 60000,
    "/relationships/@me": 60000,
    "/users/": 60000,
    "/channels/": 60000,
    "/health": 30000,
    "/version": 600000,
    "/status": 10000,
    default: 60000,
};

/**
 * ETag cache for conditional requests
 * @type {Map<string, string>}
 */
const _etagCache = new Map();

/** @type {number|null} */
let _saveTimeout = null;

/**
 * Lazily built, frozen snapshot of the non-default `_cacheTTL` prefix entries.
 *
 * `_getCacheTTL()` is a hot lookup: it runs once per warmCache() call and once
 * for every entry restored by _loadPersistentCache() (up to MAX_CACHE_ENTRIES
 * times on a page load). The old body rebuilt `Object.entries(_cacheTTL)` on
 * every one of those calls, even though the table only changes when
 * configureCacheTTL() writes a key. Build the prefix list once and reuse it;
 * configureCacheTTL() invalidates the snapshot on any real change so runtime
 * configuration stays byte-for-byte equivalent.
 */
let _ttlPrefixEntries = null;
const _ttlEntriesStats = { builds: 0 };

/** @returns {ReadonlyArray<[string, number]>} cached non-default TTL prefix entries. */
function getTtlPrefixEntries() {
    if (_ttlPrefixEntries) return _ttlPrefixEntries;
    const entries = [];
    for (const [key, ttl] of Object.entries(_cacheTTL)) {
        if (key !== "default" && typeof key === 'string') entries.push([key, ttl]);
    }
    _ttlPrefixEntries = Object.freeze(entries);
    _ttlEntriesStats.builds += 1;
    return _ttlPrefixEntries;
}

/** Test/debug hook: drop the snapshot and reset the build counter. */
function _resetTtlEntryCache() {
    _ttlPrefixEntries = null;
    _ttlEntriesStats.builds = 0;
}

/**
 * Get cache TTL for an endpoint.
 * @param {string} endpoint
 * @returns {number}
 */
function _getCacheTTL(endpoint) {
    if (typeof endpoint !== 'string') return DEFAULT_TTL_MS;
    // `endpoint` is derived from request paths that can carry server data. A
    // direct `_cacheTTL[endpoint]` lookup would walk the prototype chain, so a
    // key like "constructor"/"__proto__" could return a function or a value
    // planted by a poisoned configuration. Only own, numeric entries count.
    if (Object.prototype.hasOwnProperty.call(_cacheTTL, endpoint)) {
        const own = _cacheTTL[endpoint];
        return _isValidTtl(own) ? own : DEFAULT_TTL_MS;
    }
    for (const [key, ttl] of getTtlPrefixEntries()) {
        if (endpoint.startsWith(key)) {
            return _isValidTtl(ttl) ? ttl : DEFAULT_TTL_MS;
        }
    }
    const fallback = _cacheTTL["default"];
    return _isValidTtl(fallback) ? fallback : DEFAULT_TTL_MS;
}

/**
 * Configure cache TTL values.
 *
 * Copied entry-by-entry instead of `Object.assign`: a JSON-parsed config
 * carries an own `__proto__` key which `Object.assign` would feed to the
 * prototype setter, reparenting `_cacheTTL` and letting later lookups inherit
 * attacker-chosen TTLs for arbitrary endpoint names. Dangerous keys and
 * non-numeric values are dropped.
 * @param {Object.<string, number>} config
 */
function configureCacheTTL(config) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) return;
    let changed = false;
    for (const [key, value] of Object.entries(config)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        if (!_isValidTtl(value)) continue;
        _cacheTTL[key] = value;
        changed = true;
    }
    if (changed) _ttlPrefixEntries = null;
}

/**
 * Structural (shallow) clone of a cached value. Large responses are nested
 * snapshots (arrays of messages/members); deep-cloning them on every read was
 * O(total nested bytes) and the dominant allocation cost on cache hits. The
 * top-level container is copied so callers can add/remove entries safely,
 * while nested records are shared by reference (structural sharing). Cached
 * snapshots are treated as immutable; callers that truly need a detached
 * nested graph can pass { deepClone: true } to _getCached/_peekCached.
 * @param {*} value
 * @returns {*}
 */
function _cloneCachedValue(value) {
    if (value === null || typeof value !== "object") return value;
    _cloneStats.shallow += 1;
    return shallowClone(value);
}

/** Full detachment for the rare caller that mutates nested cached records. */
function _deepCloneCachedValue(value) {
    _cloneStats.deep += 1;
    if (value === null || typeof value !== "object") return value;
    try {
        if (typeof structuredClone === "function") return structuredClone(value);
    } catch {}
    try {
        return JSON.parse(JSON.stringify(value));
    } catch {
        return value;
    }
}

/**
 * Get cached response if valid.
 * @param {string} key
 * @param {{allowStale?: boolean}} [opts]
 * @returns {*|null}
 */
function _getCached(key, opts = {}) {
    const clone = opts.deepClone ? _deepCloneCachedValue : _cloneCachedValue;
    const cached = _cache.get(key);
    if (!cached) return null;
    if (Date.now() < cached.expires || opts.allowStale) {
        _touchCache(key); // MRU promotion — this is what makes eviction LRU
        return clone(cached.data);
    }
    _cache.delete(key);
    return null;
}

/**
 * Peek at a remembered response WITHOUT dropping it, even when it is expired.
 * Unlike _getCached this never deletes the entry, so the ETag revalidation
 * path can still answer a 304 from the stale body after the fresh-cache check
 * has run its deleting lookup.
 *
 * `clone: false` returns the cached snapshot itself (treated as immutable).
 * It exists for callers that only need to HOLD the body until a conditional
 * response arrives: cloning eagerly there charged a full top-level copy to
 * every warm GET, even the ones answered from the fresh cache or by a 200.
 * Such a caller must clone before handing the value to anyone who could
 * mutate it.
 * @param {string} key
 * @param {{deepClone?: boolean, clone?: boolean}} [opts]
 * @returns {*|null}
 */
function _peekCached(key, opts = {}) {
    const cached = _cache.get(key);
    if (!cached) return null;
    _touchCache(key);
    if (opts.clone === false) return cached.data;
    return (opts.deepClone ? _deepCloneCachedValue : _cloneCachedValue)(cached.data);
}

/**
 * Set cache entry.
 * @param {string} key
 * @param {*} data
 * @param {number} ttl
 */
function _trimMap(map) {
    let excess = map.size - _limits.entries;
    if (excess <= 0) return;
    for (const key of map.keys()) {
        if (excess-- <= 0) break;
        map.delete(key);
    }
}

/** Move a live entry to the most-recently-used end of the Map. */
function _touchCache(key) {
    const entry = _cache.get(key);
    if (!entry) return;
    _cache.delete(key);
    _cache.set(key, entry);
}

/**
 * Evict expired entries, then LRU entries until both bounds are satisfied.
 * Map iteration order is LRU -> MRU because reads promote via _touchCache.
 */
function _trimCache() {
    const now = Date.now();
    for (const [key, entry] of _cache.entries()) {
        if (entry.expires < now) {
            _cache.delete(key);
            _evictionStats.expired += 1;
        }
    }
    let total = 0;
    for (const entry of _cache.values()) total += entry.size || 0;
    for (const [key, entry] of _cache.entries()) {
        if (_cache.size <= _limits.entries && total <= _limits.bytes) break;
        total -= entry.size || 0;
        _cache.delete(key);
        _evictionStats.lru += 1;
        _evictionStats.bytes += entry.size || 0;
    }
}

function _setCache(key, data, ttl) {
    const value = _cloneCachedValue(data);
    // A non-numeric ttl (from a direct caller or a poisoned config) used to
    // produce a string/NaN expiry via `Date.now() + ttl`. Such an entry either
    // never expires or is immediately dropped; fall back to a real TTL so the
    // TTL/byte bounds remain meaningful.
    const effectiveTtl = _isValidTtl(ttl) ? ttl : DEFAULT_TTL_MS;
    _cache.set(key, {
        data: value,
        expires: Date.now() + effectiveTtl,
        size: _estimateSize(value),
    });
    _trimCache();
    _schedulePersistentSave();
}

/** Store an ETag with the same bounded-growth policy as the response cache. */
function _setEtagCache(key, etag) {
    // ETags come straight off a response header. Cap the value as well as the
    // map size so a hostile server cannot grow memory without bound by
    // sending an enormous ETag for each of the MAX_CACHE_ENTRIES keys.
    if (typeof etag !== 'string' || !etag || etag.length > MAX_ETAG_CHARS) return;
    _etagCache.set(key, etag);
    _trimMap(_etagCache);
}

/** Read an ETag and promote it to MRU so hot keys survive truncation. */
function _getEtagCache(key) {
    if (!_etagCache.has(key)) return null;
    const etag = _etagCache.get(key);
    _etagCache.delete(key);
    _etagCache.set(key, etag);
    return etag;
}

/**
 * Invalidate cache entries matching pattern.
 * @param {string|null} pattern
 * @returns {Promise<void>}
 */
async function invalidateCache(pattern = null) {
    if (pattern) {
        for (const key of _cache.keys()) {
            if (key.includes(pattern)) {
                _cache.delete(key);
            }
        }

        try {
            if (pattern.includes("/servers") && typeof clearCachedServers === "function") {
                await clearCachedServers();
            }
            if (pattern.includes("/relationships") && typeof clearCachedRelationships === "function") {
                await clearCachedRelationships();
            }
            if (pattern.includes("/users/@me") && typeof clearCachedUser === "function") {
                await clearCachedUser("current");
            }
        } catch (e) {
            console.warn("Failed to clear IndexedDB during invalidation:", e);
        }
        // Persist the removal immediately. The debounced save below would
        // leave the just-invalidated entry in the localStorage snapshot for
        // its full 2s window, and a reload inside that window resurrects it
        // via _loadPersistentCache().
        _savePersistentCache();
    } else {
        _cache.clear();
        _etagCache.clear();
        safeStorageRemove(localStorage, "plexichat_api_cache");
    }
    _schedulePersistentSave();
}

/**
 * Drop every in-memory response/ETag entry synchronously. This is the account
 * switch / session reconciliation hook: the cache key is only `METHOD:endpoint`
 * with no account component, and request()'s credential-scope guard only fires
 * when the bearer-token fingerprint changes — cookie-only sessions have no
 * JS-visible token, so their scope is identical across two accounts and the
 * previous account's authenticated GETs would otherwise be served to the next
 * one. Cancelling a pending save keeps a debounced write from resurrecting the
 * snapshot that the caller also removes from localStorage.
 */
function clearResponseCache() {
    _cache.clear();
    _etagCache.clear();
    cancelScheduledPersistentSave();
}

/**
 * Schedule persistent cache save.
 */
function _schedulePersistentSave() {
    if (_saveTimeout) return;

    _saveTimeout = setTimeout(() => {
        if (window.requestIdleCallback) {
            window.requestIdleCallback(() => {
                _savePersistentCache();
                _saveTimeout = null;
            });
        } else {
            setTimeout(() => {
                _savePersistentCache();
                _saveTimeout = null;
            }, 0);
        }
    }, 2000);
}

/**
 * Drop any pending persistent-save timer (session teardown path).
 */
function cancelScheduledPersistentSave() {
    if (_saveTimeout) {
        clearTimeout(_saveTimeout);
        _saveTimeout = null;
    }
}

/**
 * Load persistent cache from localStorage.
 * Long-TTL entries that are older than TTL/2 on reload are treated as stale
 * and not restored, so a reload always revalidates features/settings/version
 * rather than serving up to 10 minutes of stale data. Entries also keep
 * their original expiry.
 */
function _loadPersistentCache() {
    let stored;
    try {
        stored = localStorage.getItem("plexichat_api_cache");
    } catch {
        return;
    }
    const drop = () => safeStorageRemove(localStorage, "plexichat_api_cache");
    if (typeof stored !== 'string' || !stored) return;
    if (stored.length > MAX_PERSISTED_CACHE_BYTES) { drop(); return; }

    let envelope;
    try {
        envelope = JSON.parse(stored);
    } catch {
        drop();
        return;
    }
    // Validate the deserialized shape before trusting any of its fields.
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)
        || envelope.version !== cacheVersion
        || !Number.isFinite(envelope.timestamp) || envelope.timestamp < 0
        || envelope.timestamp > Date.now() + 60_000
        || !envelope.data || typeof envelope.data !== 'object' || Array.isArray(envelope.data)) {
        drop();
        return;
    }

    const now = Date.now();
    const envelopeAge = now - envelope.timestamp;
    let restored = 0;
    for (const [key, value] of Object.entries(envelope.data)) {
        if (restored >= MAX_CACHE_ENTRIES) break;
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        if (typeof key !== 'string' || key.length > 512) continue;
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        if (!Number.isFinite(value.expires)) continue;
        if (!Object.prototype.hasOwnProperty.call(value, 'data')) continue;
        let bytes;
        try { bytes = JSON.stringify(value.data).length * 2; } catch { continue; }
        if (!Number.isFinite(bytes) || bytes > MAX_PERSISTED_ENTRY_BYTES) continue;
        const logical = key.startsWith('GET:') ? key.slice(4) : key;
        const ttl = _getCacheTTL(logical);
        if (!Number.isFinite(ttl) || ttl <= 0 || value.expires <= now) continue;
        if (envelopeAge > ttl / 2) continue;
        // A tampered/poisoned localStorage snapshot can carry an arbitrary
        // future `expires`. Never trust that value beyond one TTL for the
        // endpoint: the short auth-sensitive TTLs (F9) exist precisely so a
        // rolled cookie is revalidated instead of being served a forever-stale
        // body from RAM/storage. Clamping defeats an attacker who writes a
        // snapshot with timestamp=now and expires decades into the future.
        const expires = Math.min(value.expires, now + ttl);
        const restoredData = _cloneCachedValue(value.data);
        _cache.set(key, {
            data: restoredData,
            expires,
            size: _estimateSize(restoredData),
        });
        restored += 1;
    }
    _trimCache();
}

/**
 * Save persistent cache to localStorage.
 */
function _savePersistentCache() {
    try {
        const persistentData = {};
        const now = Date.now();
        let hasData = false;

        let totalBytes = 0;
        for (const [key, value] of _cache.entries()) {
            if (
                value.expires > now &&
                (key.includes("/features") ||
                    key.includes("/settings") ||
                    key.includes("/version"))
            ) {
                let bytes;
                try { bytes = JSON.stringify(value.data).length * 2; } catch { continue; }
                if (!Number.isFinite(bytes) || bytes > MAX_PERSISTED_ENTRY_BYTES) continue;
                if (totalBytes + bytes > MAX_PERSISTED_CACHE_BYTES) break;
                persistentData[key] = value;
                totalBytes += bytes;
                hasData = true;
            }
        }

        if (hasData) {
            const envelope = {
                version: cacheVersion,
                timestamp: now,
                data: persistentData,
            };
            localStorage.setItem("plexichat_api_cache", JSON.stringify(envelope));
        } else {
            // Nothing live left to persist. Drop the envelope instead of
            // leaving a stale snapshot behind: the entries it described were
            // just invalidated, and a reload would otherwise restore them.
            safeStorageRemove(localStorage, "plexichat_api_cache");
        }
    } catch {}
}

/**
 * Warm cache with specific data.
 * @param {string} endpoint
 * @param {*} data
 * @param {number} [ttl]
 */
function warmCache(endpoint, data, ttl = null) {
    const cacheKey = `GET:${endpoint}`;
    const cacheTTL = ttl || _getCacheTTL(endpoint);
    _setCache(cacheKey, data, cacheTTL);
}

/**
 * Get cache statistics.
 * @returns {CacheStats}
 */
function getCloneStats() {
    return { shallow: _cloneStats.shallow, deep: _cloneStats.deep };
}

function getCacheStats() {
    let totalSize = 0;
    let expiredCount = 0;
    const now = Date.now();

    for (const value of _cache.values()) {
        totalSize++;
        if (value.expires < now) expiredCount++;
    }

    let bytes = 0;
    for (const value of _cache.values()) bytes += value.size || 0;
    return {
        totalEntries: totalSize,
        expiredEntries: expiredCount,
        activeEntries: totalSize - expiredCount,
        bytes,
        lruEvictions: _evictionStats.lru,
        expiredEvictions: _evictionStats.expired,
    };
}

/**
 * Clean up expired cache entries.
 */
function cleanupCache() {
    _trimCache();
}

export {
    cacheVersion,
    _cache,
    _cacheTTL,
    _etagCache,
    _saveTimeout,
    cancelScheduledPersistentSave,
    clearResponseCache,
    _getCacheTTL,
    getTtlPrefixEntries,
    _ttlEntriesStats,
    _resetTtlEntryCache,
    configureCacheTTL,
    _getCached,
    _peekCached,
    _cloneCachedValue,
    _setCache,
    _setEtagCache,
    _getEtagCache,
    invalidateCache,
    _schedulePersistentSave,
    _loadPersistentCache,
    _savePersistentCache,
    warmCache,
    getCacheStats,
    getCloneStats,
    cleanupCache,
};

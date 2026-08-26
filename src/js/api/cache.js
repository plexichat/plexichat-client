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

/** @type {string} */
const cacheVersion = "1.0";

/**
 * In-memory cache with TTL
 * @type {Map<string, {data: *, expires: number}>}
 */
const _cache = new Map();

/**
 * Cache TTL configuration per endpoint pattern
 * @type {Object.<string, number>}
 */
const _cacheTTL = {
    "/users/@me": 300000,
    "/users/@me/features": 600000,
    "/users/@me/settings": 300000,
    "/servers": 300000,
    "/servers/": 300000,
    "/relationships/@me": 300000,
    "/users/": 300000,
    "/channels/": 300000,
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
 * Get cache TTL for an endpoint.
 * @param {string} endpoint
 * @returns {number}
 */
function _getCacheTTL(endpoint) {
    if (_cacheTTL[endpoint]) return _cacheTTL[endpoint];
    for (const [key, ttl] of Object.entries(_cacheTTL)) {
        if (key !== "default" && endpoint.startsWith(key)) return ttl;
    }
    return _cacheTTL["default"];
}

/**
 * Configure cache TTL values.
 * @param {Object.<string, number>} config
 */
function configureCacheTTL(config) {
    Object.assign(_cacheTTL, config);
}

/**
 * Get cached response if valid.
 * @param {string} key
 * @returns {*|null}
 */
function _getCached(key) {
    const cached = _cache.get(key);
    if (cached && Date.now() < cached.expires) {
        return cached.data;
    }
    _cache.delete(key);
    return null;
}

/**
 * Set cache entry.
 * @param {string} key
 * @param {*} data
 * @param {number} ttl
 */
function _setCache(key, data, ttl) {
    _cache.set(key, { data, expires: Date.now() + ttl });
    _schedulePersistentSave();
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
    } else {
        _cache.clear();
    }
    _schedulePersistentSave();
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
 */
function _loadPersistentCache() {
    try {
        const stored = localStorage.getItem("plexichat_api_cache");
        if (stored) {
            const envelope = JSON.parse(stored);

            if (!envelope.version || envelope.version !== cacheVersion) {
                console.log("API Cache version mismatch, clearing...");
                safeStorageRemove(localStorage, "plexichat_api_cache");
                return;
            }

            const data = envelope.data || {};
            const now = Date.now();
            Object.entries(data).forEach(([key, value]) => {
                if (value.expires > now) {
                    _cache.set(key, value);
                }
            });
        }
    } catch (e) {
        console.warn("Failed to load persistent API cache:", e);
    }
}

/**
 * Save persistent cache to localStorage.
 */
function _savePersistentCache() {
    try {
        const persistentData = {};
        const now = Date.now();
        let hasData = false;

        for (const [key, value] of _cache.entries()) {
            if (
                value.expires > now &&
                (key.includes("/features") ||
                    key.includes("/settings") ||
                    key.includes("/version"))
            ) {
                persistentData[key] = value;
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
function getCacheStats() {
    let totalSize = 0;
    let expiredCount = 0;
    const now = Date.now();

    for (const value of _cache.values()) {
        totalSize++;
        if (value.expires < now) expiredCount++;
    }

    return {
        totalEntries: totalSize,
        expiredEntries: expiredCount,
        activeEntries: totalSize - expiredCount,
    };
}

/**
 * Clean up expired cache entries.
 */
function cleanupCache() {
    const now = Date.now();
    for (const [key, value] of _cache.entries()) {
        if (value.expires < now) {
            _cache.delete(key);
        }
    }
}

export {
    cacheVersion,
    _cache,
    _cacheTTL,
    _etagCache,
    _saveTimeout,
    cancelScheduledPersistentSave,
    _getCacheTTL,
    configureCacheTTL,
    _getCached,
    _setCache,
    invalidateCache,
    _schedulePersistentSave,
    _loadPersistentCache,
    _savePersistentCache,
    warmCache,
    getCacheStats,
    cleanupCache,
};

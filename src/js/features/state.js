/**
 * Shared state for ratchet feature cache
 * @module features/state
 */

/**
 * @type {boolean|null}
 */
let _ratchetFeatureCache = null;

/**
 * @type {number}
 */
let _ratchetFeatureCheckedAt = 0;

/**
 * @returns {boolean|null}
 */
export function getRatchetFeatureCache() {
    return _ratchetFeatureCache;
}

/**
 * Only a real boolean (or null to clear) is a valid cache value. This slot is
 * reachable from `window.PlexiFeatures._ratchetFeatureCache`, so a clobbered or
 * hostile script must not be able to store a truthy string/object and have
 * `isChannelRatchetEnabled()` return it as if the server granted the feature.
 * Unexpected values are ignored, leaving the last trustworthy value intact.
 *
 * @param {boolean|null} v
 * @returns {void}
 */
export function setRatchetFeatureCache(v) {
    if (v === null || typeof v === 'boolean') {
        _ratchetFeatureCache = v;
    }
}

/**
 * @returns {number}
 */
export function getRatchetFeatureCheckedAt() {
    return _ratchetFeatureCheckedAt;
}

/**
 * Accept only finite, non-negative timestamps. `Infinity` would keep the
 * feature-flag cache from ever expiring (`now - Infinity` is always less than
 * the TTL), and `NaN`/negatives would corrupt the freshness check. Both are
 * reachable through the public `window.PlexiFeatures` slot, so reject them.
 *
 * @param {number} v
 * @returns {void}
 */
export function setRatchetFeatureCheckedAt(v) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        _ratchetFeatureCheckedAt = v;
    }
}
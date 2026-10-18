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
 * @param {boolean|null} v
 * @returns {void}
 */
export function setRatchetFeatureCache(v) {
    _ratchetFeatureCache = v;
}

/**
 * @returns {number}
 */
export function getRatchetFeatureCheckedAt() {
    return _ratchetFeatureCheckedAt;
}

/**
 * @param {number} v
 * @returns {void}
 */
export function setRatchetFeatureCheckedAt(v) {
    _ratchetFeatureCheckedAt = v;
}
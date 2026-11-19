/**
 * Channel Ratchet Encryption feature
 * @module features/ratchet
 */

import {
    getRatchetFeatureCache,
    setRatchetFeatureCache,
    getRatchetFeatureCheckedAt,
    setRatchetFeatureCheckedAt,
} from './state.js';
import {
    setMessageRatchet,
    decryptMessageContent,
} from './message-decryption.js';

/**
 * Returns true when the server license feature
 * `channel_ratchet_encryption` is enabled for the current user.
 * The result is cached in memory for 60 seconds.
 * @param {boolean} [force=false] - Force a fresh check
 * @returns {Promise<boolean>}
 */
export async function isChannelRatchetEnabled(force = false) {
    const now = Date.now();
    const cached = getRatchetFeatureCache();
    // Only a real boolean is a trustworthy cache hit. A poisoned truthy value
    // (string/object) must not be returned as if the server had granted the
    // feature, no matter who wrote it through the public cache slot.
    if (!force && typeof cached === 'boolean' && (now - getRatchetFeatureCheckedAt()) < 60000) {
        return cached;
    }
    let enabled = false;
    try {
        if (typeof PlexiAPI !== 'undefined' && typeof PlexiAPI.getMyFeatures === 'function') {
            const result = await PlexiAPI.getMyFeatures();
            if (result && !result.error) {
                const features = result.features || result;
                if (Array.isArray(features)) {
                    enabled = features.some((f) => {
                        if (typeof f === 'string') return f === 'channel_ratchet_encryption';
                        // Read name/key as own properties only: a polluted
                        // Object.prototype must not turn an unrelated feature
                        // entry into a ratchet grant.
                        if (!f || typeof f !== 'object') return false;
                        return (Object.prototype.hasOwnProperty.call(f, 'name') && f.name === 'channel_ratchet_encryption')
                            || (Object.prototype.hasOwnProperty.call(f, 'key') && f.key === 'channel_ratchet_encryption');
                    });
                } else if (features && typeof features === 'object') {
                    // Own-property check: an inherited `channel_ratchet_encryption`
                    // (prototype pollution elsewhere in the app) must not grant a
                    // feature the server never returned.
                    enabled = Object.prototype.hasOwnProperty.call(features, 'channel_ratchet_encryption')
                        && Boolean(features.channel_ratchet_encryption);
                }
            }
        }
    } catch {
        enabled = false;
    }
    setRatchetFeatureCache(enabled);
    setRatchetFeatureCheckedAt(now);
    return enabled;
}

/**
 * Fetch the active ratchet interval for a channel. Returns
 * null when the feature is disabled or the channel has no
 * active interval.
 * @param {string} channelId
 * @returns {Promise<number|null>}
 */
export async function getChannelRatchetSnapshot(channelId) {
    // A truthy non-channel value (e.g. [] or {}) passed the old `!channelId`
    // guard and reached the API/cache as String(channelId) == ''. Restrict the
    // identifier to a non-empty string or a finite number so hostile/odd
    // values cannot become cache keys or be sent upstream.
    if (typeof channelId === 'string') {
        if (channelId.trim() === '') return null;
    } else if (typeof channelId === 'number') {
        if (!Number.isFinite(channelId)) return null;
    } else {
        return null;
    }
    if (typeof PlexiAPI === 'undefined' || typeof PlexiAPI.getChannelRatchet !== 'function') {
        return null;
    }
    if (!(await isChannelRatchetEnabled())) {
        return null;
    }
    try {
        const result = await PlexiAPI.getChannelRatchet(channelId);
        if (result && !result.error && result.interval) {
            if (window.cacheChannelRatchetInterval) {
                window.cacheChannelRatchetInterval(channelId, result.interval);
            }
            return result.interval;
        }
    } catch {
        return null;
    }
    return null;
}

/** @type {object|null} */
let _plexiRatchet = null;

/**
 * Lazily build the PlexiRatchet singleton, bound to the API facade and the
 * in-memory interval cache. Returns null until both PlexiRatchet and
 * PlexiAPI are available (script load order).
 * @returns {object|null}
 */
function _getRatchet() {
    if (_plexiRatchet) return _plexiRatchet;
    if (typeof globalThis.PlexiRatchet !== 'function') return null;
    if (typeof PlexiAPI === 'undefined' || typeof PlexiAPI.getChannelRatchet !== 'function') return null;
    const api = {
        getChannelRatchet: (id) => PlexiAPI.getChannelRatchet(id),
        getChannelIntervals: (id) =>
            typeof PlexiAPI.getChannelIntervals === 'function' ? PlexiAPI.getChannelIntervals(id) : null,
    };
    const cache = {
        get: async (key) => (window.getCachedChannelRatchetInterval ? window.getCachedChannelRatchetInterval(key) : null),
        set: async (key, value) => {
            if (window.cacheChannelRatchetInterval) window.cacheChannelRatchetInterval(key, value);
        },
        delete: async (key) => {
            if (window.invalidateChannelRatchetInterval) window.invalidateChannelRatchetInterval(key);
        },
    };
    _plexiRatchet = new globalThis.PlexiRatchet({ api, cache });
    // Expose the singleton so websocket-dispatch can evict its in-memory
    // interval map when a RATCHET_UPDATE arrives. Without this the handler's
    // invalidate() call was dead code and a rotated channel kept stale keys.
    if (typeof window !== 'undefined') {
        window.__plexiRatchetInstance = _plexiRatchet;
    }
    setMessageRatchet(_plexiRatchet);
    return _plexiRatchet;
}

/**
 * Drop every cached copy of a channel's ratchet interval.
 *
 * Called when the server announces a rotation; the next lookup then refetches
 * the new interval instead of decrypting with a stale key. Safe to call before
 * the ratchet has been created (it only clears the module-level cache).
 * @param {string|number} channelId
 * @returns {void}
 */
export function invalidateChannelRatchet(channelId) {
    if (channelId === undefined || channelId === null) return;
    if (_plexiRatchet && typeof _plexiRatchet.invalidate === 'function') {
        _plexiRatchet.invalidate(channelId);
    }
    if (typeof window !== 'undefined' && window.invalidateChannelRatchetInterval) {
        window.invalidateChannelRatchetInterval(channelId);
    }
}

/**
 * Render-time helper: decrypt a message's ``ENC:3:`` content when present,
 * leaving every other message untouched. The rest of the pipeline is
 * plaintext, so this is normally a no-op.
 * @param {string|number} channelId
 * @param {object} message
 * @returns {Promise<object>}
 */
export async function decryptMessageForRender(channelId, message) {
    _getRatchet();
    return decryptMessageContent(channelId, message);
}

if (typeof window !== 'undefined') {
    window.decryptChannelMessageContent = decryptMessageForRender;
    window.invalidateChannelRatchet = invalidateChannelRatchet;
}
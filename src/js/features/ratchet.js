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
    if (!force && getRatchetFeatureCache() !== null && (now - getRatchetFeatureCheckedAt()) < 60000) {
        return getRatchetFeatureCache();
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
                        return f && (f.name === 'channel_ratchet_encryption' || f.key === 'channel_ratchet_encryption');
                    });
                } else if (features && typeof features === 'object') {
                    enabled = Boolean(features.channel_ratchet_encryption);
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
    if (!channelId) return null;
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
    setMessageRatchet(_plexiRatchet);
    return _plexiRatchet;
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
}
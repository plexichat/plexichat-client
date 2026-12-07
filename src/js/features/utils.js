/**
 * Utility functions used across PlexiFeatures modules
 * These are re-exports from the global utils or inline implementations
 * @module features/utils
 */

/**
 * Escape HTML special characters
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Escape HTML attribute values
 * @param {string} str
 * @returns {string}
 */
export function escapeAttribute(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Bounded LRU memo for the feature-panel timestamp formatter.
 *
 * The bookmarks, scheduled-messages and reports panels render a row per entry
 * and each row calls formatTimestamp(). Date.prototype.toLocaleString builds a
 * fresh Intl.DateTimeFormat on every call, so re-rendering an unchanged list
 * (search, filter, a single-row update) paid that cost once per row. The output
 * is a pure function of the instant and the runtime locale, never of the
 * signed-in user or any mutable state, so memoizing it cannot serve stale or
 * cross-user data; the cap keeps a hostile response with many distinct stamps
 * from pinning unbounded memory.
 */
export const FEATURE_FORMAT_TS_CACHE_CAP = 256;
const _formatTsCache = new Map();

/** Drop every cached formatted string (e.g. after a runtime locale change). */
export function clearFeatureFormatTimestampCache() { _formatTsCache.clear(); }

/** Diagnostics snapshot for perf regression tests. */
export function getFeatureFormatTimestampCacheStats() {
    return { size: _formatTsCache.size, cap: FEATURE_FORMAT_TS_CACHE_CAP };
}

/**
 * Format timestamp to human readable
 * @param {string|number} ts
 * @returns {string}
 */
export function formatTimestamp(ts) {
    if (!ts) return '';
    // The API serves Unix milliseconds. A numeric value below the millisecond
    // epoch boundary is read as seconds (legacy callers), and a non-numeric
    // string is parsed as a date string.
    let value = ts;
    if (typeof ts === 'number' || /^\d+$/.test(String(ts))) {
        const n = Number(ts);
        value = n < 10000000000 ? n * 1000 : n;
    }
    const key = `${typeof value}\u0000${String(value)}`;
    const hit = _formatTsCache.get(key);
    if (hit !== undefined) {
        _formatTsCache.delete(key);
        _formatTsCache.set(key, hit); // refresh LRU recency
        return hit;
    }
    const formatted = new Date(value).toLocaleString();
    if (_formatTsCache.size >= FEATURE_FORMAT_TS_CACHE_CAP) {
        _formatTsCache.delete(_formatTsCache.keys().next().value);
    }
    _formatTsCache.set(key, formatted);
    return formatted;
}

/**
 * Show toast notification
 * @param {string} message
 * @param {string} type - 'success' | 'error' | 'info' | 'warning'
 */
export function showToast(message, type = 'info') {
    if (typeof window.showToast === 'function') {
        window.showToast(message, type);
    } else {
        console.log(`[${type.toUpperCase()}] ${message}`);
    }
}

/**
 * Render loading block HTML
 * @param {string} message
 * @returns {string}
 */
export function renderLoadingBlock(message = 'Loading...') {
    // Use this module's own escaper, never the mutable `window.escapeHtml`
    // bridge. A clobbered bridge (identity function) would let a caller-
    // controlled message inject markup into this innerHTML string.
    return `<div class="loading-block"><div class="spinner"></div><p>${escapeHtml(message)}</p></div>`;
}

/**
 * Render spinner HTML
 * @param {string} size - 'xs' | 'sm' | 'md' | 'lg'
 * @returns {string}
 */
export function renderSpinner(size = 'md') {
    return `<div class="spinner spinner-${size}" role="status" aria-label="Loading"></div>`;
}
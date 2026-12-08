/**
 * Plexichat UI Utilities - Timestamp formatting
 */

/**
 * Bounded LRU of Intl.DateTimeFormat instances.
 *
 * `Date.prototype.toLocaleTimeString` / `toLocaleDateString` allocate a fresh
 * formatter on every call in most engines. Rendering a channel re-formats
 * hundreds of rows with the same handful of option shapes, so build each
 * formatter once and reuse it. The key is only a fixed call-site label and a
 * literal options object -- never row content, user input or a formatted
 * value -- so a cache hit cannot serve one row's time to another row. The
 * local timezone/locale are fixed for a page lifetime (a change reloads the
 * page), and `clearDateFormatterCache()` is available for the rare case that
 * needs an explicit reset.
 */
export const DATE_FORMATTER_CACHE_CAP = 32;
export const dateFormatterCache = new Map();

/**
 * Return a shared formatter for a call site and option shape.
 * @param {string} key - Fixed call-site label (e.g. 'time-24').
 * @param {Intl.DateTimeFormatOptions} options - Literal formatting options.
 * @returns {Intl.DateTimeFormat}
 */
export function getDateTimeFormatter(key, options) {
    const cacheKey = `${key}\u0000${JSON.stringify(options)}`;
    const cached = dateFormatterCache.get(cacheKey);
    if (cached) {
        // Refresh recency so the least-recently-used entry is evicted first.
        dateFormatterCache.delete(cacheKey);
        dateFormatterCache.set(cacheKey, cached);
        return cached;
    }
    const formatter = new Intl.DateTimeFormat([], options);
    dateFormatterCache.set(cacheKey, formatter);
    while (dateFormatterCache.size > DATE_FORMATTER_CACHE_CAP) {
        dateFormatterCache.delete(dateFormatterCache.keys().next().value);
    }
    return formatter;
}

/** Drop all cached formatters (e.g. after a locale/timezone change). */
export function clearDateFormatterCache() {
    dateFormatterCache.clear();
}

/**
 * Normalize a server timestamp to Unix milliseconds.
 *
 * Server timestamps may arrive as Unix milliseconds, as legacy seconds, or as
 * a digit-only string. `new Date('1718452800000')` is Invalid Date while
 * `new Date(1718452800000)` is valid, and arithmetic on two Invalid Dates
 * yields NaN -- so comparisons (e.g. the message time-grouping window) must
 * normalize first instead of passing the raw value to `new Date()`.
 *
 * @param {number|string} timestamp
 * @returns {number} Unix milliseconds, or NaN when the value is not numeric.
 */
export function normalizeTimestampMs(timestamp) {
    let value = timestamp;
    if (typeof value === 'string' && /^\d+$/.test(value)) {
        value = Number(value);
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return NaN;
    }
    return value > 0 && value < 1e12 ? value * 1000 : value;
}

export function formatTimestamp(timestamp, short = false, allowFuture = false) {
    if (!timestamp) return '';
    // Coerce digit-only strings to Number first: `new Date('1760000000000')`
    // is Invalid Date (string parsing), while `new Date(1760000000000)` is
    // valid. Callers such as the plexiscribe revision history pass
    // String(created_at), so without this every history row renders
    // "Invalid Date". Non-numeric strings still fall through to the Date
    // parser below (ISO dates keep working).
    let value = timestamp;
    if (typeof value === 'string' && /^\d+$/.test(value)) {
        value = Number(value);
    }
    // Standardize to milliseconds if it's in seconds
    const normalizedTimestamp = value < 10000000000 ? value * 1000 : value;
    const date = new Date(normalizedTimestamp);
    // Intl.DateTimeFormat#format throws a RangeError on an invalid Date. A
    // malformed server/legacy timestamp must degrade to an empty label (the
    // same contract as formatAbsoluteTimestamp) instead of aborting the whole
    // message list or panel that is rendering it.
    if (Number.isNaN(date.getTime())) return '';

    if (short) {
        return getDateTimeFormatter('time-24', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
    }

    const now = new Date();
    const diff = now - date;

    if (diff < 0) {
        const absDiff = Math.abs(diff);
        if (!allowFuture) {
            if (absDiff < 300000) return 'Just now';
            return getDateTimeFormatter('date', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
        }
        if (absDiff < 60000) return 'In less than a minute';
        if (absDiff < 3600000) return `In ${Math.floor(absDiff / 60000)}m`;
        if (absDiff < 86400000) return `In ${Math.floor(absDiff / 3600000)}h`;
        return getDateTimeFormatter('date', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
    }

    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return getDateTimeFormatter('time', { hour: '2-digit', minute: '2-digit' }).format(date);
    if (diff < 604800000) return getDateTimeFormatter('weekday-time', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
    return getDateTimeFormatter('date', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

/**
 * Absolute local date and time, for tooltips and accessible names.
 *
 * `formatTimestamp` deliberately returns a relative label ("Just now",
 * "5m ago") for recent messages. That label is computed once when a row
 * renders, so it goes stale while the view stays open, and it drops the date
 * entirely for anything under a week old. A `title`/accessible name must not
 * inherit that behaviour: it needs the exact instant, stable regardless of
 * when it is read. Accepts the same millisecond / legacy-seconds / digit-only
 * string inputs as `formatTimestamp`.
 *
 * @param {number|string} timestamp
 * @returns {string} e.g. "Jun 15, 2024, 12:00 PM"; '' for empty/invalid input
 */
export function formatAbsoluteTimestamp(timestamp) {
    if (!timestamp) return '';
    let value = timestamp;
    if (typeof value === 'string' && /^\d+$/.test(value)) {
        value = Number(value);
    }
    if (typeof value === 'number' && !Number.isFinite(value)) return '';
    const normalizedTimestamp = typeof value === 'number' && value > 0 && value < 1e12 ? value * 1000 : value;
    const date = new Date(normalizedTimestamp);
    if (Number.isNaN(date.getTime())) return '';
    return getDateTimeFormatter('datetime-absolute', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(date);
}

/**
 * Plexichat UI Utilities - Timestamp formatting
 */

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

    if (short) {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }

    const now = new Date();
    const diff = now - date;

    if (diff < 0) {
        const absDiff = Math.abs(diff);
        if (!allowFuture) {
            if (absDiff < 300000) return 'Just now';
            return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
        }
        if (absDiff < 60000) return 'In less than a minute';
        if (absDiff < 3600000) return `In ${Math.floor(absDiff / 60000)}m`;
        if (absDiff < 86400000) return `In ${Math.floor(absDiff / 3600000)}h`;
        return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    }

    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (diff < 604800000) return date.toLocaleDateString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

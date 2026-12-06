/**
 * Bounded, shared Intl.DateTimeFormat cache for settings timestamp rows.
 *
 * formatDate() (settings/utils.js) and the two data-export renderers used to
 * call Date.prototype.toLocaleString() once per mounted row. Every such call
 * constructs a fresh Intl.DateTimeFormat carrying the same seven numeric
 * fields, so a device/session/export list with N rows paid for N formatter
 * builds on every render. Only the immutable formatter is shared: the
 * timestamp still comes from each caller's own row data on every call, so no
 * user state is cached and a changed value can never be stale.
 *
 * @module settings/date-format-cache
 */

/** Exact fill-in for the options a bare Date#toLocaleString() expands to. */
export const SETTINGS_DATE_TIME_OPTIONS = Object.freeze({
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
});

/** Bounded so a stream of distinct (hostile) option shapes cannot grow forever. */
export const SETTINGS_DATE_FORMATTER_CAP = 16;

const _formatters = new Map();
export const settingsDateFormatterStats = { builds: 0, hits: 0 };

export function resetSettingsDateFormatterStats() {
    settingsDateFormatterStats.builds = 0;
    settingsDateFormatterStats.hits = 0;
}

export function clearSettingsDateFormatterCache() {
    _formatters.clear();
}

export function settingsDateFormatterCacheSize() {
    return _formatters.size;
}

/**
 * Shared formatter for an option set. Distinct option sets get distinct
 * entries; LRU recency is refreshed on every hit.
 */
export function getSettingsDateTimeFormatter(options = SETTINGS_DATE_TIME_OPTIONS) {
    const key = JSON.stringify(options == null ? null : options);
    const hit = _formatters.get(key);
    if (hit !== undefined) {
        _formatters.delete(key);
        _formatters.set(key, hit);
        settingsDateFormatterStats.hits += 1;
        return hit;
    }
    settingsDateFormatterStats.builds += 1;
    const formatter = new Intl.DateTimeFormat(undefined, options);
    if (_formatters.size >= SETTINGS_DATE_FORMATTER_CAP) {
        const oldest = _formatters.keys().next().value;
        if (oldest !== undefined) _formatters.delete(oldest);
    }
    _formatters.set(key, formatter);
    return formatter;
}

/**
 * Format a Date exactly as Date#toLocaleString() did, including its literal
 * "Invalid Date" string for an unparsable value (Intl#format would throw).
 */
export function formatSettingsDate(date) {
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return getSettingsDateTimeFormatter().format(date);
}

/** Convenience for callers that hold a timestamp rather than a Date. */
export function formatSettingsDateTime(value) {
    return formatSettingsDate(new Date(value));
}

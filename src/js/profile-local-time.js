/**
 * Local time in the profile modal, and the timezone picker options.
 *
 * The timezone is part of the visibility-projected profile GET: a limited or
 * private profile simply carries no ``timezone`` key, and an owner who never
 * set one has none either. In both cases the modal shows a plain "unavailable"
 * fallback instead of guessing from the viewer's own zone. A stored zone is
 * resolved by the browser's Intl data; anything malformed falls back the same
 * way rather than throwing inside a profile render.
 *
 * The displayed clock refreshes while the modal stays open: a timeout aligned
 * to the next minute boundary repaints HH:MM and re-arms itself, and stops as
 * soon as the hosting modal is closed or the element leaves the document (the
 * modal element is cached and reused across opens, so a leaked timer would
 * otherwise run forever).
 *
 * @module profile-local-time
 */

/** Mirrors the backend cap (ProfileManager.MAX_TIMEZONE_LENGTH). */
export const MAX_PROFILE_TIMEZONE_LENGTH = 64;

/** Shown when no usable zone is available (unset, withheld or malformed). */
export const LOCAL_TIME_FALLBACK = 'Local time: unavailable';

const MINUTE_MS = 60_000;

/**
 * Common zones used when the engine has no Intl.supportedValuesOf (older
 * browsers). The viewer's own zone and the stored value are appended at
 * runtime, so this list only needs to cover the frequent picks.
 */
export const FALLBACK_TIMEZONE_OPTIONS = Object.freeze([
    'UTC',
    'Africa/Cairo',
    'Africa/Johannesburg',
    'America/Anchorage',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Mexico_City',
    'America/New_York',
    'America/Sao_Paulo',
    'America/Toronto',
    'Asia/Dubai',
    'Asia/Hong_Kong',
    'Asia/Kolkata',
    'Asia/Shanghai',
    'Asia/Singapore',
    'Asia/Tokyo',
    'Australia/Melbourne',
    'Australia/Perth',
    'Australia/Sydney',
    'Europe/Amsterdam',
    'Europe/Berlin',
    'Europe/London',
    'Europe/Madrid',
    'Europe/Moscow',
    'Europe/Paris',
    'Europe/Rome',
    'Europe/Stockholm',
    'Europe/Warsaw',
    'Pacific/Auckland',
    'Pacific/Honolulu',
]);

/**
 * Whether a value can be used as an IANA zone identifier.
 *
 * Rejects fixed offsets ("+02:00") and free-form labels even though modern
 * Intl accepts offsets: the backend stores only tz-database names, so the
 * picker and the display agree on what "a timezone" means. The browser's Intl
 * data is the final authority on whether the name resolves.
 * @param {unknown} zone
 * @returns {boolean}
 */
export function isValidTimeZone(zone) {
    if (typeof zone !== 'string') return false;
    const text = zone.trim();
    if (!text || text.length > MAX_PROFILE_TIMEZONE_LENGTH) return false;
    // IANA names start with a letter ("UTC", "Europe/London"); offsets don't.
    if (!/^[A-Za-z]/.test(text)) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: text });
        return true;
    } catch {
        return false;
    }
}

/**
 * Extract a usable timezone from a profile payload. Tolerates the
 * ``{ profile: {...} }`` envelope, a flat profile, error payloads and
 * non-string values; anything unusable becomes ``''``.
 * @param {unknown} profile
 * @returns {string}
 */
export function profileTimezone(profile) {
    const source = profile && typeof profile === 'object' ? profile : null;
    const nested =
        source?.profile && typeof source.profile === 'object'
            ? source.profile
            : source;
    const value = nested?.timezone;
    if (typeof value !== 'string') return '';
    const text = value.trim().slice(0, MAX_PROFILE_TIMEZONE_LENGTH);
    return isValidTimeZone(text) ? text : '';
}

/**
 * Format the current time in ``zone`` as 24-hour ``HH:MM``. Returns ``''``
 * for an unusable zone or instant so callers can fall back explicitly.
 * @param {unknown} zone
 * @param {Date|number} [now]
 * @returns {string}
 */
export function formatLocalTime(zone, now = new Date()) {
    if (!isValidTimeZone(zone)) return '';
    const date = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(date.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('en-GB', {
            timeZone: zone.trim(),
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).format(date);
    } catch {
        return '';
    }
}

/**
 * The full line rendered in the profile modal.
 * @param {unknown} zone
 * @param {Date|number} [now]
 * @returns {string}
 */
export function localTimeText(zone, now = new Date()) {
    const time = formatLocalTime(zone, now);
    return time ? `Local time: ${time}` : LOCAL_TIME_FALLBACK;
}

/**
 * Paint the local-time line for a profile payload.
 * @param {HTMLElement|null|undefined} element
 * @param {unknown} profile
 * @param {Date|number} [now]
 * @returns {boolean} false when no element was supplied
 */
export function syncProfileLocalTime(element, profile, now = new Date()) {
    if (!element) return false;
    element.textContent = localTimeText(profileTimezone(profile), now);
    return true;
}

/**
 * Sorted zone choices for the settings picker: the engine's canonical list
 * (or the bundled fallback), plus UTC, the viewer's zone and the currently
 * stored zone so a value the engine omits from its list (aliases, Etc zones)
 * can still be selected and preserved.
 * @param {string} [selected]
 * @param {Intl} [intl]
 * @returns {string[]}
 */
export function timezoneOptions(selected = '', intl = globalThis.Intl) {
    let zones = [];
    try {
        if (typeof intl?.supportedValuesOf === 'function') {
            zones = intl.supportedValuesOf('timeZone');
        }
    } catch {
        zones = [];
    }
    const choices = new Set(['UTC']);
    const source =
        Array.isArray(zones) && zones.length
            ? zones
            : FALLBACK_TIMEZONE_OPTIONS;
    source.forEach((zone) => {
        if (typeof zone === 'string' && zone) choices.add(zone);
    });
    try {
        const local = intl?.DateTimeFormat?.().resolvedOptions?.().timeZone;
        if (typeof local === 'string' && local) choices.add(local);
    } catch {
        // No DateTimeFormat on the injected object: keep the list as-is.
    }
    const wanted = typeof selected === 'string' ? selected.trim() : '';
    if (wanted && isValidTimeZone(wanted)) choices.add(wanted);
    return [...choices].sort();
}

/** Milliseconds until the next wall-clock minute boundary. */
export function millisecondsUntilNextMinute(now = new Date()) {
    const ms = now instanceof Date ? now.getTime() : Number(now);
    if (!Number.isFinite(ms)) return MINUTE_MS;
    return MINUTE_MS - (ms % MINUTE_MS);
}

/**
 * Stop the refresh timer attached to ``element``, if any.
 * @param {HTMLElement|null|undefined} element
 * @returns {boolean}
 */
export function stopProfileLocalTimeRefresh(element) {
    if (!element) return false;
    if (element._localTimeTimer != null) {
        const clear = element._localTimeClearTimeout || clearTimeout;
        clear(element._localTimeTimer);
        element._localTimeTimer = null;
    }
    return true;
}

/**
 * Paint the local time now and keep it fresh while the modal is open.
 *
 * The timeout is aligned to the next minute so the clock flips exactly when
 * the minute does, then re-arms every minute. It stops itself once the modal
 * is hidden or detached. Timer functions and the clock are injectable so the
 * behaviour is testable without real waiting.
 * @param {HTMLElement|null|undefined} element
 * @param {unknown} profile
 * @param {{setTimeout?: Function, clearTimeout?: Function, now?: () => Date}} [options]
 * @returns {boolean}
 */
export function startProfileLocalTimeRefresh(element, profile, options = {}) {
    if (!element) return false;
    const setT = options.setTimeout || globalThis.setTimeout;
    const clearT = options.clearTimeout || globalThis.clearTimeout;
    const now = options.now || (() => new Date());

    stopProfileLocalTimeRefresh(element);
    element._localTimeClearTimeout = clearT;

    const tick = () => {
        syncProfileLocalTime(element, profile, now());
        const modal =
            typeof element.closest === 'function'
                ? element.closest('.modal')
                : null;
        if (!modal || modal.classList?.contains('hidden')) {
            stopProfileLocalTimeRefresh(element);
            return;
        }
        element._localTimeTimer = setT(tick, millisecondsUntilNextMinute(now()));
    };

    syncProfileLocalTime(element, profile, now());
    element._localTimeTimer = setT(tick, millisecondsUntilNextMinute(now()));
    return true;
}

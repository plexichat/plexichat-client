/**
 * Settings Appearance - safe handling of untrusted setting values
 * @module settings/appearance/safe-style
 */

/**
 * Coerce an untrusted font-size setting to a bounded numeric string before it
 * is interpolated into the `--font-size-base` CSS custom property.
 *
 * Font size comes from localStorage (which the cloud-settings loader mirrors
 * from the server) as well as the range slider. A poisoned stored/server value
 * such as `999999` or `14px; color:red` must never reach `setProperty()`, or it
 * blows up / blanks the entire UI (`font-size: var(--font-size-base)`).
 *
 * @param {*} value - Raw setting value
 * @param {*} [fallback='14'] - Value used when the input is not a finite number
 * @returns {string} A clamped, numeric font size in pixels (no unit suffix)
 */
export function normalizeFontSize(value, fallback = '14') {
    if (value === '' || value == null) return String(fallback);
    const num = Number(value);
    if (!Number.isFinite(num)) return String(fallback);
    // The slider in settings.html is min=12 / max=20; keep server/stored
    // values inside the same range so they cannot break the layout.
    return String(Math.min(20, Math.max(12, num)));
}

/**
 * Find a radio/checkbox input by its name and value without interpolating the
 * (server- or storage-controlled) value into a CSS selector string.
 *
 * `name` is always a hardcoded literal at call sites; `value` is compared as
 * data, so a value like `"]` or `"` cannot break out of the selector and throw
 * a SyntaxError that aborts theme loading.
 *
 * @param {string} name - Input group name (constant, not user-supplied)
 * @param {string} value - Value to match against
 * @returns {HTMLInputElement|null}
 */
export function findInputByValue(name, value) {
    const inputs = document.querySelectorAll(`input[name="${name}"]`);
    for (const input of inputs) {
        if (input.value === String(value)) return input;
    }
    return null;
}

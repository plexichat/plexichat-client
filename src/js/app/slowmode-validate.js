// Pure validator for the channel slowmode ("rate limit") numeric input.
//
// The Create/Edit Channel form advertises 0-21600 seconds for "Slowmode"
// (see src/app.html), but its submit path used parseInt(value || "0"):
// out-of-range, fractional, negative or non-numeric input was sent unchanged
// (or as NaN) with no inline feedback. Keeping the parsing in one place lets
// the form explain what is wrong instead of guessing what the user meant.
export const SLOWMODE_MIN = 0;
export const SLOWMODE_MAX = 21600;
export const SLOWMODE_DEFAULT = 0;
export const SLOWMODE_ERROR =
  'Slowmode must be a whole number of seconds between 0 and 21600.';

// The custom entry in the slowmode <select>: it reveals the number input so
// any value the API accepts stays reachable, not just the presets.
export const SLOWMODE_CUSTOM = 'custom';

// Preset choices for the Create/Edit Channel form. Mirrors the backend's
// src/core/servers/slowmode.py; keep both lists in sync.
export const SLOWMODE_PRESETS = [
  { label: 'Off', seconds: 0 },
  { label: '5 seconds', seconds: 5 },
  { label: '10 seconds', seconds: 10 },
  { label: '30 seconds', seconds: 30 },
  { label: '1 minute', seconds: 60 },
  { label: '5 minutes', seconds: 300 },
  { label: '15 minutes', seconds: 900 },
  { label: '1 hour', seconds: 3600 },
];

export function isSlowmodePreset(seconds) {
  return SLOWMODE_PRESETS.some((preset) => preset.seconds === Number(seconds));
}

/**
 * Split a stored slowmode value into the <select> value and the custom input.
 * Values that are not presets keep their exact number in the custom field so
 * editing a channel never silently rounds its existing setting.
 * @param {number|string|null|undefined} rawSeconds
 * @returns {{preset: string, custom: string}}
 */
export function slowmodeFieldValues(rawSeconds) {
  const seconds = Number(rawSeconds);
  if (!Number.isFinite(seconds) || seconds < SLOWMODE_MIN) {
    return { preset: String(SLOWMODE_DEFAULT), custom: '' };
  }
  if (isSlowmodePreset(seconds)) {
    return { preset: String(seconds), custom: '' };
  }
  return { preset: SLOWMODE_CUSTOM, custom: String(seconds) };
}

/**
 * The raw value the validator should see for the current form state.
 * @param {string} presetValue
 * @param {string} customValue
 * @returns {string}
 */
export function slowmodeRawValue(presetValue, customValue) {
  return presetValue === SLOWMODE_CUSTOM ? customValue : presetValue;
}

export function validateSlowmode(rawValue) {
  const raw = String(rawValue ?? '').trim();
  if (raw === '') return { ok: true, value: SLOWMODE_DEFAULT, error: '' };

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(value) ||
      value < SLOWMODE_MIN || value > SLOWMODE_MAX) {
    return { ok: false, value: null, error: SLOWMODE_ERROR };
  }
  return { ok: true, value, error: '' };
}

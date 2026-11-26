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

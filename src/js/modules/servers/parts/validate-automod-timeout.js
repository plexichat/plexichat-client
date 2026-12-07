// Pure validator for the AutoMod "Timeout User" action's
// "Duration (seconds)" numeric input.
//
// The rule editor advertises a minimum of 60 seconds (min="60" in
// server-settings-ui.js), but saveAutomodRule() used
// `parseInt(value) || 300`: values below 60, negatives, fractional and
// non-numeric input were either sent to the API unchanged or silently
// replaced by the 300s default, with no inline feedback. Keeping the parsing
// here in one pure function lets the form explain what is wrong instead of
// guessing what the user meant, and keeps no state that could leak across
// account switches.
export const AUTOMOD_TIMEOUT_MIN = 60;
export const AUTOMOD_TIMEOUT_DEFAULT = 300;
export const AUTOMOD_TIMEOUT_ERROR =
  'Timeout duration must be a whole number of seconds of at least 60.';

export function validateAutomodTimeout(rawValue) {
  const raw = String(rawValue ?? '').trim();
  if (raw === '') return { ok: true, value: AUTOMOD_TIMEOUT_DEFAULT, error: '' };

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(value) || value < AUTOMOD_TIMEOUT_MIN) {
    return { ok: false, value: null, error: AUTOMOD_TIMEOUT_ERROR };
  }
  return { ok: true, value, error: '' };
}

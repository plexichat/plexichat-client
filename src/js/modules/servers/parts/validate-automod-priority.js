// Pure validator for the AutoMod rule editor's "Priority" numeric input.
//
// Unlike the other numeric fields in that form, Priority had no validator: the
// save path used `parseInt(value) || 0`, so fractional values were silently
// truncated, negative / absurdly large values were sent to the API unchanged,
// and non-numeric input was coerced to the default 0 with no inline feedback.
// The field now advertises 0-100 (see server-settings-ui.js) and parsing lives
// here in one pure function so the form can explain what is wrong instead of
// guessing what the user meant, with no state that could leak across account
// switches.
export const AUTOMOD_PRIORITY_MIN = 0;
export const AUTOMOD_PRIORITY_MAX = 100;
export const AUTOMOD_PRIORITY_DEFAULT = 0;
export const AUTOMOD_PRIORITY_ERROR =
  'Priority must be a whole number between 0 and 100.';

export function validateAutomodPriority(rawValue) {
  const raw = String(rawValue ?? '').trim();
  if (raw === '') return { ok: true, value: AUTOMOD_PRIORITY_DEFAULT, error: '' };

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(value) ||
      value < AUTOMOD_PRIORITY_MIN || value > AUTOMOD_PRIORITY_MAX) {
    return { ok: false, value: null, error: AUTOMOD_PRIORITY_ERROR };
  }
  return { ok: true, value, error: '' };
}

// Pure validator for the PlexiSum link-sharing "Link expiry in days" input.
//
// The dialog advertised only min="1" (no max) and its Create-link handler used
// `Math.max(1, Number(expiry.value) || 7)`: fractional days, absurdly long
// retention, negatives, zero and non-numeric input were silently clamped or
// coerced and baked into the share URL with no inline feedback. The sibling
// PlexiStash share panel caps link lifetime at 2,592,000 seconds (30 days), so
// the same 1-30 whole-day ceiling is applied here. Keeping the parsing in one
// pure function lets the dialog explain what is wrong instead of guessing, and
// keeps no state that could leak across workbook/account switches.
export const SHARE_EXPIRY_MIN_DAYS = 1;
export const SHARE_EXPIRY_MAX_DAYS = 30;
export const SHARE_EXPIRY_DEFAULT_DAYS = 7;
export const SHARE_EXPIRY_ERROR =
  'Link expiry must be a whole number of days between 1 and 30.';

export function validateShareExpiryDays(rawValue) {
  const raw = String(rawValue ?? '').trim();
  if (raw === '') {
    return { ok: true, value: SHARE_EXPIRY_DEFAULT_DAYS, error: '' };
  }

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(value) ||
      value < SHARE_EXPIRY_MIN_DAYS || value > SHARE_EXPIRY_MAX_DAYS) {
    return { ok: false, value: null, error: SHARE_EXPIRY_ERROR };
  }
  return { ok: true, value, error: '' };
}

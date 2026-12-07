/**
 * Per-user profile accent colour.
 *
 * The accent is optional presentation metadata owned by the profile's user.
 * It is only ever painted from a strict `#rrggbb` value: the backend validates
 * and stores the same shape, and this helper re-validates before handing the
 * value to an inline CSS custom property, so a malformed payload can never
 * become arbitrary CSS. The ring is scoped to the profile-modal avatar; it
 * does not re-theme the app for other viewers.
 *
 * @module profile-accent
 */

/** Mirrors the backend shape: exactly six hex digits after `#`. */
export const MAX_PROFILE_ACCENT_LENGTH = 7;

/** Swatch shown in the colour input when the profile has no accent yet. */
export const DEFAULT_PROFILE_ACCENT = '#5865f2';

const ACCENT_HEX = /^#[0-9a-f]{6}$/i;

/**
 * Normalize a raw accent value to lowercase `#rrggbb`, or `''` when it is not
 * exactly a six-digit hex colour. Non-strings and padded values are rejected
 * (only surrounding whitespace is trimmed).
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeProfileAccent(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.length !== MAX_PROFILE_ACCENT_LENGTH || !ACCENT_HEX.test(trimmed)) {
    return '';
  }
  return trimmed.toLowerCase();
}

/**
 * Extract the accent from a profile payload. Tolerates the
 * ``{ profile: {...} }`` envelope, a flat profile, error payloads and
 * non-string values; anything unusable becomes ``''``.
 * @param {unknown} profile
 * @returns {string}
 */
export function profileAccentColor(profile) {
  const source = profile && typeof profile === 'object' ? profile : null;
  const nested =
    source?.profile && typeof source.profile === 'object'
      ? source.profile
      : source;
  return normalizeProfileAccent(nested?.accent_color);
}

/**
 * Paint (or clear) the accent ring on an element. The only style written is
 * the `--profile-accent` custom property holding a validated hex colour; CSS
 * owns the ring geometry. Unset/withheld/invalid values remove the property
 * and the ring class, leaving the element exactly as it was.
 * @param {HTMLElement|null|undefined} element
 * @param {unknown} profile
 * @returns {boolean} false when no element was supplied
 */
export function syncProfileAccent(element, profile) {
  if (!element) return false;
  const accent = profileAccentColor(profile);
  const style = element.style;
  if (style && typeof style.setProperty === 'function') {
    if (accent) {
      style.setProperty('--profile-accent', accent);
    } else if (typeof style.removeProperty === 'function') {
      style.removeProperty('--profile-accent');
    }
  }
  if (typeof element.classList?.toggle === 'function') {
    element.classList.toggle('profile-accent-ring', Boolean(accent));
  }
  return true;
}

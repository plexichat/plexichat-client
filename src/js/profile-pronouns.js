/**
 * Profile pronouns display ("they/them" next to the display name).
 *
 * The pronouns value itself is server-authoritative: the profile GET applies
 * the owner's visibility projection before this code ever sees a value, so a
 * limited/private profile simply carries no ``pronouns`` key and nothing is
 * painted. This helper only normalizes the envelope shapes the profile APIs
 * return (``{ profile: { pronouns } }`` or a flat profile object) and syncs
 * the modal element. Painting is text-only (``textContent``), an absent or
 * failed fetch clears the element, and the ``hidden`` class keeps an unset
 * value from occupying layout or leaking the previously viewed user's
 * pronouns into the next profile open.
 */

/** Mirrors the backend cap (ProfileManager.MAX_PRONOUNS_LENGTH) and the
 *  edit-profile field's ``maxlength``. */
export const MAX_PROFILE_PRONOUNS_LENGTH = 40;

/**
 * Extract the displayable pronouns string from a profile payload.
 * Tolerates the ``{ profile: {...} }`` envelope, a flat profile, error
 * payloads, and non-string values; anything unusable becomes ``''``.
 */
export function profilePronounsText(profile) {
  const source = profile && typeof profile === 'object' ? profile : null;
  const nested =
    source?.profile && typeof source.profile === 'object'
      ? source.profile
      : source;
  const value = nested?.pronouns;
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_PROFILE_PRONOUNS_LENGTH);
}

/**
 * Paint pronouns into the profile modal element, or clear+hide it when the
 * profile carries none. @returns {boolean} false when no element was supplied
 */
export function syncProfilePronouns(element, profile) {
  if (!element) return false;
  const text = profilePronounsText(profile);
  element.textContent = text;
  if (typeof element.classList?.toggle === 'function') {
    element.classList.toggle('hidden', !text);
  }
  return true;
}

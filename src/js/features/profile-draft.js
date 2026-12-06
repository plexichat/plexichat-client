/**
 * Pure unsaved-draft guard for the Edit Profile dialog (#edit-profile-modal).
 *
 * The dialog prefills its fields from the server and then lets the user edit
 * the bio, the custom status and the social links. Every dismissal used to
 * reset the form with no warning, silently throwing those edits away. The
 * dialog now snapshots the fields it showed on each open and asks before a
 * close discards a changed draft. These helpers keep no state of their own, so
 * the decision is testable with plain stubs and no DOM; the snapshot itself
 * lives on the cached modal element.
 *
 * @module features/profile-draft
 */

export const PROFILE_DISCARD_MESSAGE = 'You have unsaved changes. Discard them?';

/** Field ids whose typed values make up the user's draft. */
export const PROFILE_DRAFT_FIELD_IDS = Object.freeze([
    'profile-bio',
    'profile-status',
    'profile-status-emoji',
    'profile-pronouns',
    'profile-location',
    'profile-timezone',
    'profile-banner',
    'profile-accent-value',
    'profile-github',
    'profile-twitter',
    'profile-website',
]);

/** Normalize a map of field values into a fixed-order snapshot array. */
export function profileDraftSnapshot(values) {
    return PROFILE_DRAFT_FIELD_IDS.map((id) => {
        const value = values?.[id];
        return value == null ? '' : String(value);
    });
}

/** True when any current field differs from the snapshot captured at open. */
export function isProfileDraftDirty(currentValues, cleanSnapshot) {
    if (!Array.isArray(cleanSnapshot)) return false;
    const current = profileDraftSnapshot(currentValues);
    return current.some((value, index) => value !== cleanSnapshot[index]);
}

/**
 * Decide whether a close may proceed. Fails closed when the draft is dirty and
 * no confirmer is available, so typed text is never discarded silently.
 * @param {boolean} dirty
 * @param {(message: string) => boolean} [confirmer] e.g. window.confirm
 * @returns {boolean}
 */
export function mayDiscardProfileDraft(dirty, confirmer) {
    if (!dirty) return true;
    if (typeof confirmer !== 'function') return false;
    return confirmer(PROFILE_DISCARD_MESSAGE) === true;
}

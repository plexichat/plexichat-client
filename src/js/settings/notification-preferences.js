/**
 * Notification preference helpers shared by the settings UI and cloud loaders.
 *
 * DM and mention preferences live on the signed-in account (`dm_notifications`
 * / `mention_notifications` in the cloud settings store). The browser keeps a
 * local mirror so the toggles render instantly and keep working offline. That
 * mirror must be namespaced by user id: otherwise user A turning DM
 * notifications off is inherited by user B in the same browser profile.
 *
 * Resolve the identity at the point of use (not once at boot) so a same-tab
 * account switch cannot misdirect a later toggle write. Fall back to the
 * active-user marker and, failing that, the bare key only when no identity is
 * known (anonymous / node tests), where there is no second account to leak to.
 *
 * This module only depends on the storage helpers so both the settings page
 * and `ui/theme.js` (which owns the canonical cloud writer) can import it
 * without an import cycle.
 */

import { readStorage, writeStorage } from '../storage.js';

export const DM_NOTIFICATION_KEY = 'plexichat-dm-notif';
export const MENTION_NOTIFICATION_KEY = 'plexichat-mention-notif';
export const DAILY_DIGEST_KEY = 'plexichat-daily-digest';

export const DM_NOTIFICATION_SETTING = 'dm_notifications';
export const MENTION_NOTIFICATION_SETTING = 'mention_notifications';
export const DAILY_DIGEST_SETTING = 'daily_digest';

/**
 * Monotonic edit counter per cloud notification setting. A settings-page
 * hydration pass snapshots it before its request and must not overwrite a
 * control whose counter moved while that request was in flight: the user's
 * change is newer than the fetched value.
 */
const _preferenceEditGenerations = new Map();

/**
 * Cloud settings whose latest local edit has not finished its write yet. A
 * read started after the edit can still carry the pre-write value (the GET may
 * race the PUT), so hydration also waits for the write to settle.
 */
const _preferenceWritesPending = new Set();

/**
 * Snapshot of a notification setting's local edit state, used to decide
 * whether a hydration response is still safe to apply.
 * @param {string} settingKey
 * @returns {{generation: number, pending: boolean}}
 */
export function notificationPreferenceEditState(settingKey) {
    return {
        generation: _preferenceEditGenerations.get(settingKey) || 0,
        pending: _preferenceWritesPending.has(settingKey),
    };
}

/**
 * Record that the user just changed a notification preference.
 * @param {string} settingKey
 */
export function beginNotificationPreferenceEdit(settingKey) {
    const { generation } = notificationPreferenceEditState(settingKey);
    _preferenceEditGenerations.set(settingKey, generation + 1);
    _preferenceWritesPending.add(settingKey);
}

/**
 * Record that the edit's cloud write settled (saved, refused or dropped).
 * @param {string} settingKey
 */
export function endNotificationPreferenceEdit(settingKey) {
    _preferenceWritesPending.delete(settingKey);
}

/**
 * Whether a hydration response captured as `snapshot` may still be applied:
 * no write was pending when it started, none is pending now, and the user has
 * not edited the control since.
 * @param {string} settingKey
 * @param {{generation: number, pending: boolean}} snapshot
 * @returns {boolean}
 */
export function isNotificationPreferenceHydratable(settingKey, snapshot) {
    const current = notificationPreferenceEditState(settingKey);
    return snapshot.pending === false
        && current.pending === false
        && current.generation === snapshot.generation;
}

/**
 * Build the localStorage key for a local-only notification preference.
 * @param {string} baseKey
 * @param {string|number|null|undefined} [userId]
 * @returns {string}
 */
export function notificationPreferenceKey(baseKey, userId) {
    let id = userId;
    if (id === undefined) {
        try {
            id = globalThis.window?.AppState?.currentUser?.id;
            if (id === null || id === undefined || id === '') {
                id = globalThis.localStorage?.getItem('plexichat-active-user-id');
            }
        } catch {
            id = null;
        }
    }
    if (id === null || id === undefined || id === '') return baseKey;
    return `${baseKey}:${encodeURIComponent(String(id))}`;
}

/**
 * Read a notification preference from the current account's local mirror.
 * Missing values fall back to `fallback` (enabled for the pre-existing DM and
 * mention mirrors, disabled for the opt-in daily digest).
 * @param {string} baseKey
 * @param {boolean} [fallback=true]
 * @returns {boolean}
 */
export function readNotificationPreference(baseKey, fallback = true) {
    const stored = readStorage(notificationPreferenceKey(baseKey));
    if (stored === null || stored === undefined) return fallback;
    return stored !== 'false';
}

/**
 * Write a notification preference to the current account's local mirror.
 * @param {string} baseKey
 * @param {boolean} enabled
 * @returns {boolean} true only when the value was actually persisted
 */
export function writeNotificationPreference(baseKey, enabled) {
    return writeStorage(notificationPreferenceKey(baseKey), enabled);
}

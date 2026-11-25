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

export const DM_NOTIFICATION_SETTING = 'dm_notifications';
export const MENTION_NOTIFICATION_SETTING = 'mention_notifications';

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
 * Missing values default to enabled, matching the server default.
 * @param {string} baseKey
 * @returns {boolean}
 */
export function readNotificationPreference(baseKey) {
    return readStorage(notificationPreferenceKey(baseKey)) !== 'false';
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

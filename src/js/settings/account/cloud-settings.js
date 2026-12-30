/**
 * Settings Module - Cloud Settings
 * @module settings/account/cloud-settings
 */

import { PlexiAPI } from '../../api.js';
import { applyTheme, applyAccentColor, applyLayoutMode, allowDmsFromToChecked } from '../utils.js';
import { readStorage, writeStorage } from '../../storage.js';
import { settingFlag } from '../../ui/theme.js';
import { normalizeFontSize, findInputByValue } from '../appearance/safe-style.js';
import {
    DM_NOTIFICATION_KEY,
    MENTION_NOTIFICATION_KEY,
    DAILY_DIGEST_KEY,
    DM_NOTIFICATION_SETTING,
    MENTION_NOTIFICATION_SETTING,
    DAILY_DIGEST_SETTING,
    readNotificationPreference,
    writeNotificationPreference,
    notificationPreferenceEditState,
    isNotificationPreferenceHydratable,
} from '../notification-preferences.js';

/**
 * Loads cloud settings and applies them to the UI
 * @async
 * @function
 * @export
 * @name loadCloudSettingsForSettingsPage
 */
export async function loadCloudSettingsForSettingsPage() {
    try {
        // Snapshot the notification controls before the request. The response
        // may be older than a change the user makes while it is in flight (or
        // older than a write that is still pending), and copying it over the
        // control would silently undo that change; those keys are skipped
        // below instead.
        const notificationAtRequest = {
            dm: notificationPreferenceEditState(DM_NOTIFICATION_SETTING),
            mention: notificationPreferenceEditState(MENTION_NOTIFICATION_SETTING),
            digest: notificationPreferenceEditState(DAILY_DIGEST_SETTING),
        };
        const result = await PlexiAPI.getSettings();
        if (result && result.error) {
            console.warn('Failed to fetch cloud settings:', result.error);
            return;
        }

        const settings = result?.settings || {};
        // The hydration pass finishes after first paint. A control the user has
        // already changed is not overwritten here: their change is newer than
        // the value this request fetched, and copying the fetched value over it
        // is what silently undid it.
        const appearanceTouched = window.PLEXICHAT_APPEARANCE_DIRTY === true;

        if (!appearanceTouched && settings.theme) {
            // The apply* bridge already persists the value to localStorage; an
            // extra writeStorage here was a redundant synchronous round-trip.
            applyTheme(settings.theme);
            const themeInput = findInputByValue('theme', settings.theme);
            if (themeInput) themeInput.checked = true;
        }

        if (!appearanceTouched && settings.accent_color) {
            applyAccentColor(settings.accent_color);
            const accentInput = findInputByValue('accent', settings.accent_color);
            if (accentInput) accentInput.checked = true;
        }

        if (!appearanceTouched && settings.font_size) {
            const fontSizeInput = document.getElementById('font-size');
            const fontSizeValue = document.getElementById('font-size-value');
            if (fontSizeInput) {
                // Server-supplied font size is untrusted: clamp it to the
                // slider range before it reaches a CSS custom property or
                // localStorage so a poisoned value cannot break the UI.
                const fontSize = normalizeFontSize(settings.font_size);
                fontSizeInput.value = fontSize;
                if (fontSizeValue) fontSizeValue.textContent = fontSize + 'px';
                document.documentElement.style.setProperty('--font-size-base', fontSize + 'px');
                writeStorage('plexichat-font-size', fontSize);
            }
        }

        if (!appearanceTouched && settings.compact_mode !== undefined) {
            const isCompact = settingFlag(settings.compact_mode);
            document.body.classList.toggle('compact-mode', isCompact);
            writeStorage('plexichat-compact', isCompact);
            const compactInput = document.getElementById('compact-mode');
            if (compactInput) compactInput.checked = isCompact;
        }

        if (!appearanceTouched && settings.always_show_timestamps !== undefined) {
            const showTimestamps = settingFlag(settings.always_show_timestamps);
            document.body.classList.toggle('hide-timestamps', !showTimestamps);
            writeStorage('plexichat-hide-timestamps', (!showTimestamps).toString());
            const timestampInput = document.getElementById('always-show-timestamps');
            if (timestampInput) timestampInput.checked = showTimestamps;
        }

        if (!appearanceTouched && settings.collapsible_sidebar !== undefined) {
            const collapsible = settingFlag(settings.collapsible_sidebar);
            writeStorage('plexichat-collapsible-sidebar', collapsible);
            const sidebarInput = document.getElementById('collapsible-sidebar');
            if (sidebarInput) sidebarInput.checked = collapsible;
        }

        if (!appearanceTouched && settings.layout_mode) {
            applyLayoutMode(settings.layout_mode);
            const layoutModeInput = findInputByValue('layout-mode', settings.layout_mode);
            if (layoutModeInput) layoutModeInput.checked = true;
        }

        // Notification preferences are account settings. The server is the
        // source of truth: reflect its values into the controls and the local
        // mirror instead of leaving a toggle that shows one thing while the
        // account is stored as another. A missing key keeps the local value.
        // A control the user changed (or whose write is pending) since this
        // request started is skipped: the fetched value is older than it.
        if (settings.dm_notifications !== undefined
            && isNotificationPreferenceHydratable(DM_NOTIFICATION_SETTING, notificationAtRequest.dm)) {
            const enabled = settingFlag(settings.dm_notifications);
            if (enabled !== readNotificationPreference(DM_NOTIFICATION_KEY)) {
                writeNotificationPreference(DM_NOTIFICATION_KEY, enabled);
            }
            const dmNotifInput = document.getElementById('dm-notifications');
            if (dmNotifInput) dmNotifInput.checked = enabled;
        }

        if (settings.mention_notifications !== undefined
            && isNotificationPreferenceHydratable(MENTION_NOTIFICATION_SETTING, notificationAtRequest.mention)) {
            const enabled = settingFlag(settings.mention_notifications);
            if (enabled !== readNotificationPreference(MENTION_NOTIFICATION_KEY)) {
                writeNotificationPreference(MENTION_NOTIFICATION_KEY, enabled);
            }
            const mentionNotifInput = document.getElementById('mention-notifications');
            if (mentionNotifInput) mentionNotifInput.checked = enabled;
        }

        // The daily digest is opt-in, so a missing cloud value must not fall
        // back to the enabled default the DM/mention mirrors use.
        if (settings.daily_digest !== undefined
            && isNotificationPreferenceHydratable(DAILY_DIGEST_SETTING, notificationAtRequest.digest)) {
            const enabled = settingFlag(settings.daily_digest);
            if (enabled !== readNotificationPreference(DAILY_DIGEST_KEY, false)) {
                writeNotificationPreference(DAILY_DIGEST_KEY, enabled);
            }
            const digestInput = document.getElementById('daily-digest');
            if (digestInput) digestInput.checked = enabled;
        }

        if (settings.allow_friend_requests !== undefined) {
            const allowFr = settingFlag(settings.allow_friend_requests);
            const frInput = document.getElementById('allow-friend-requests');
            if (frInput) frInput.checked = allowFr;
        }

        if (settings.show_activity_status !== undefined) {
            const showActivity = settingFlag(settings.show_activity_status);
            const activityInput = document.getElementById('show-activity');
            if (activityInput) activityInput.checked = showActivity;
        }

        if (settings.read_receipts_enabled !== undefined) {
            const readReceipts = settingFlag(settings.read_receipts_enabled);
            const rrInput = document.getElementById('read-receipts');
            if (rrInput) rrInput.checked = readReceipts;
        }

        if (settings.typing_indicators_enabled !== undefined) {
            const typingInd = settingFlag(settings.typing_indicators_enabled);
            const tiInput = document.getElementById('typing-indicators');
            if (tiInput) tiInput.checked = typingInd;
        }

        if (settings.show_online_status !== undefined) {
            const showOnline = settingFlag(settings.show_online_status);
            const onlineInput = document.getElementById('show-online-status');
            if (onlineInput) onlineInput.checked = showOnline;
        }

        if (settings.profile_visibility) {
            const pvSelect = document.getElementById('profile-visibility');
            if (pvSelect) pvSelect.value = settings.profile_visibility;
        }

        if (settings.default_dm_behavior) {
            writeStorage('plexichat-default-dm-behavior', settings.default_dm_behavior);
            const dmbSelect = document.getElementById('default-dm-behavior');
            if (dmbSelect) {
                dmbSelect.value = settings.default_dm_behavior;
                const fixedDmContainer = document.getElementById('fixed-dm-container');
                if (fixedDmContainer) {
                    fixedDmContainer.classList.toggle('hidden', settings.default_dm_behavior !== 'fixed');
                }
            }
        }
        if (settings.fixed_dm_id) {
            // Normalize with String(): a snowflake id must be stored as its
            // exact decimal string, never as a rounded JSON number.
            writeStorage('plexichat-fixed-dm-id', String(settings.fixed_dm_id));
            const fdmiInput = document.getElementById('fixed-dm-id');
            if (fdmiInput) fdmiInput.value = String(settings.fixed_dm_id);
        }

        console.log('Cloud settings loaded for settings page');
    } catch (err) {
        console.warn('Failed to load cloud settings:', err);
    }

    try {
        const msgResult = await PlexiAPI.getMessagingSettings();
        if (msgResult && !msgResult.error) {
            if (msgResult.read_receipts_enabled !== undefined) {
                const rrInput = document.getElementById('read-receipts');
                if (rrInput) rrInput.checked = msgResult.read_receipts_enabled;
            }
            if (msgResult.typing_indicators_enabled !== undefined) {
                const tiInput = document.getElementById('typing-indicators');
                if (tiInput) tiInput.checked = msgResult.typing_indicators_enabled;
            }
            if (msgResult.allow_dms_from !== undefined) {
                const dmInput = document.getElementById('allow-dms');
                // Hydrate through the same mapping the change handler writes
                // back with: only 'everyone' is checked. Showing 'friends' as
                // checked made the toggle lie about the stored privacy value
                // and the next off/on round-trip widened DMs to everyone.
                if (dmInput) dmInput.checked = allowDmsFromToChecked(msgResult.allow_dms_from);
            }
            if (msgResult.compact_messages_enabled !== undefined) {
                const cmInput = document.getElementById('compact-messages');
                if (cmInput) cmInput.checked = msgResult.compact_messages_enabled;
            }
        } else {
            const cmInput = document.getElementById('compact-messages');
            if (cmInput) cmInput.checked = readStorage('plexichat-compact-messages-enabled') !== 'false';
        }
    } catch (err) {
        console.warn('Failed to load messaging settings:', err);
    }
}

// Classic-script callers resolve this through the bare global.
if (typeof window !== 'undefined') {
    window.loadCloudSettingsForSettingsPage = loadCloudSettingsForSettingsPage;
}
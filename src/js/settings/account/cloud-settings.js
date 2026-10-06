/**
 * Settings Module - Cloud Settings
 * @module settings/account/cloud-settings
 */

import { PlexiAPI } from '../../api.js';
import { applyTheme, applyAccentColor, applyLayoutMode } from '../utils.js';
import { settingFlag } from '../../ui/theme.js';

/**
 * Safely finds a radio/checkbox input by its name and value without injecting
 * the (server-controlled) value into a CSS selector string.
 * @param {string} name - Input group name (constant, not user-supplied)
 * @param {string} value - Value to match against
 * @returns {HTMLInputElement|null}
 */
function selectInputByValue(name, value) {
    const inputs = document.querySelectorAll(`input[name="${name}"]`);
    for (const input of inputs) {
        if (input.value === String(value)) return input;
    }
    return null;
}

/**
 * Loads cloud settings and applies them to the UI
 * @async
 * @function
 * @export
 * @name loadCloudSettingsForSettingsPage
 */
export async function loadCloudSettingsForSettingsPage() {
    try {
        const result = await PlexiAPI.getSettings();
        if (result && result.error) {
            console.warn('Failed to fetch cloud settings:', result.error);
            return;
        }

        const settings = result?.settings || {};

        if (settings.theme) {
            applyTheme(settings.theme);
            localStorage.setItem('plexichat-theme', settings.theme);
            const themeInput = selectInputByValue('theme', settings.theme);
            if (themeInput) themeInput.checked = true;
        }

        if (settings.accent_color) {
            applyAccentColor(settings.accent_color);
            localStorage.setItem('plexichat-accent', settings.accent_color);
            const accentInput = selectInputByValue('accent', settings.accent_color);
            if (accentInput) accentInput.checked = true;
        }

        if (settings.font_size) {
            const fontSizeInput = document.getElementById('font-size');
            const fontSizeValue = document.getElementById('font-size-value');
            if (fontSizeInput) {
                fontSizeInput.value = settings.font_size;
                if (fontSizeValue) fontSizeValue.textContent = settings.font_size + 'px';
                document.documentElement.style.setProperty('--font-size-base', settings.font_size + 'px');
                localStorage.setItem('plexichat-font-size', settings.font_size);
            }
        }

        if (settings.compact_mode !== undefined) {
            const isCompact = settingFlag(settings.compact_mode);
            document.body.classList.toggle('compact-mode', isCompact);
            localStorage.setItem('plexichat-compact', isCompact);
            const compactInput = document.getElementById('compact-mode');
            if (compactInput) compactInput.checked = isCompact;
        }

        if (settings.always_show_timestamps !== undefined) {
            const showTimestamps = settingFlag(settings.always_show_timestamps);
            document.body.classList.toggle('hide-timestamps', !showTimestamps);
            localStorage.setItem('plexichat-hide-timestamps', (!showTimestamps).toString());
            const timestampInput = document.getElementById('always-show-timestamps');
            if (timestampInput) timestampInput.checked = showTimestamps;
        }

        if (settings.collapsible_sidebar !== undefined) {
            const collapsible = settingFlag(settings.collapsible_sidebar);
            localStorage.setItem('plexichat-collapsible-sidebar', collapsible);
            const sidebarInput = document.getElementById('collapsible-sidebar');
            if (sidebarInput) sidebarInput.checked = collapsible;
        }

        if (settings.layout_mode) {
            applyLayoutMode(settings.layout_mode);
            localStorage.setItem('plexichat-layout-mode', settings.layout_mode);
            const layoutModeInput = selectInputByValue('layout-mode', settings.layout_mode);
            if (layoutModeInput) layoutModeInput.checked = true;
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
            localStorage.setItem('plexichat-default-dm-behavior', settings.default_dm_behavior);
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
            localStorage.setItem('plexichat-fixed-dm-id', String(settings.fixed_dm_id));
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
                if (dmInput) dmInput.checked = msgResult.allow_dms_from === 'everyone' || msgResult.allow_dms_from === 'friends';
            }
            if (msgResult.compact_messages_enabled !== undefined) {
                const cmInput = document.getElementById('compact-messages');
                if (cmInput) cmInput.checked = msgResult.compact_messages_enabled;
            }
        } else {
            const cmInput = document.getElementById('compact-messages');
            if (cmInput) cmInput.checked = localStorage.getItem('plexichat-compact-messages-enabled') !== 'false';
        }
    } catch (err) {
        console.warn('Failed to load messaging settings:', err);
    }
}

// Classic-script callers resolve this through the bare global.
if (typeof window !== 'undefined') {
    window.loadCloudSettingsForSettingsPage = loadCloudSettingsForSettingsPage;
}
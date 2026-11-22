/**
 * Settings Module - Session Settings
 * @module settings/sessions/settings
 */

import { syncSettingToCloud } from '../utils.js';
import { readLocalSetting, writeLocalSetting } from '../storage.js';

/**
 * Sets up session settings (duration, extend on activity, remember device)
 * @function
 * @export
 * @name setupSessionSettings
 */
export function setupSessionSettings() {
    const sessionDuration = document.getElementById('session-duration');
    const extendOnActivity = document.getElementById('extend-session-on-activity');
    const rememberDevice = document.getElementById('remember-device');
    const filterMessageRequests = document.getElementById('filter-message-requests');
    const serverInvitePrivacy = document.getElementById('server-invite-privacy');

    if (sessionDuration) {
        const savedDuration = readLocalSetting('plexichat-session-duration', '168');
        sessionDuration.value = savedDuration;

        let lastSavedDuration = savedDuration;
        sessionDuration.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const outcome = await syncSettingToCloud('session_duration_hours', requested);
            if (outcome && outcome.ok === false) {
                e.target.value = lastSavedDuration;
                writeLocalSetting('plexichat-session-duration', lastSavedDuration);
                window.showToast('Failed to update session duration', 'error');
                return;
            }
            lastSavedDuration = requested;
            writeLocalSetting('plexichat-session-duration', requested);
            window.showToast('Session duration updated', 'success');
        });
    }

    if (extendOnActivity) {
        const savedExtend = readLocalSetting('plexichat-extend-session') !== 'false';
        extendOnActivity.checked = savedExtend;

        let lastSavedExtend = savedExtend;
        extendOnActivity.addEventListener('change', async (e) => {
            const requested = e.target.checked;
            const outcome = await syncSettingToCloud(
                'extend_session_on_activity',
                requested.toString(),
            );
            if (outcome && outcome.ok === false) {
                e.target.checked = lastSavedExtend;
                writeLocalSetting('plexichat-extend-session', lastSavedExtend.toString());
                window.showToast('Failed to update session settings', 'error');
                return;
            }
            lastSavedExtend = requested;
            writeLocalSetting('plexichat-extend-session', requested.toString());
            window.showToast(
                'Session extension ' + (requested ? 'enabled' : 'disabled'),
                'success',
            );
        });
    }

    if (rememberDevice) {
        const savedRemember = readLocalSetting('plexichat-remember-device') === 'true';
        rememberDevice.checked = savedRemember;

        let lastSavedRemember = savedRemember;
        rememberDevice.addEventListener('change', async (e) => {
            const requested = e.target.checked;
            const outcome = await syncSettingToCloud('remember_device', requested.toString());
            if (outcome && outcome.ok === false) {
                e.target.checked = lastSavedRemember;
                writeLocalSetting('plexichat-remember-device', lastSavedRemember.toString());
                window.showToast('Failed to update session settings', 'error');
                return;
            }
            lastSavedRemember = requested;
            writeLocalSetting('plexichat-remember-device', requested.toString());
            window.showToast('Device trust ' + (requested ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (filterMessageRequests) {
        const savedFilter = readLocalSetting('plexichat-filter-message-requests') !== 'false';
        filterMessageRequests.checked = savedFilter;

        let lastSavedFilter = savedFilter;
        filterMessageRequests.addEventListener('change', async (e) => {
            const requested = e.target.checked;
            const outcome = await syncSettingToCloud('filter_message_requests', requested.toString());
            if (outcome && outcome.ok === false) {
                e.target.checked = lastSavedFilter;
                writeLocalSetting('plexichat-filter-message-requests', lastSavedFilter.toString());
                window.showToast('Failed to update session settings', 'error');
                return;
            }
            lastSavedFilter = requested;
            writeLocalSetting('plexichat-filter-message-requests', requested.toString());
            window.showToast(
                'Message request filtering ' + (requested ? 'enabled' : 'disabled'),
                'success',
            );
        });
    }

    if (serverInvitePrivacy) {
        const savedPrivacy = readLocalSetting('plexichat-server-invite-privacy', 'everyone');
        serverInvitePrivacy.value = savedPrivacy;

        let lastSavedPrivacy = savedPrivacy;
        serverInvitePrivacy.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const outcome = await syncSettingToCloud('server_invite_privacy', requested);
            if (outcome && outcome.ok === false) {
                e.target.value = lastSavedPrivacy;
                writeLocalSetting('plexichat-server-invite-privacy', lastSavedPrivacy);
                window.showToast('Failed to update server invite privacy', 'error');
                return;
            }
            lastSavedPrivacy = requested;
            writeLocalSetting('plexichat-server-invite-privacy', requested);
            window.showToast('Server invite privacy updated', 'success');
        });
    }
}

// Cloud sync goes through the canonical shared writer re-exported from
// settings/utils.js (ui/theme.js): debounced, messaging-aware, single store.

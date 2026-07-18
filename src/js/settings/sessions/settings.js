/**
 * Settings Module - Session Settings
 * @module settings/sessions/settings
 */

import { showToast } from '../utils.js';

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
        const savedDuration = localStorage.getItem('plexichat-session-duration') || '168';
        sessionDuration.value = savedDuration;

        sessionDuration.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-session-duration', e.target.value);
            syncSettingToCloud('session_duration_hours', e.target.value);
            showToast('Session duration updated', 'success');
        });
    }

    if (extendOnActivity) {
        const savedExtend = localStorage.getItem('plexichat-extend-session') !== 'false';
        extendOnActivity.checked = savedExtend;

        extendOnActivity.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-extend-session', e.target.checked.toString());
            syncSettingToCloud('extend_session_on_activity', e.target.checked.toString());
            showToast('Session extension ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (rememberDevice) {
        const savedRemember = localStorage.getItem('plexichat-remember-device') === 'true';
        rememberDevice.checked = savedRemember;

        rememberDevice.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-remember-device', e.target.checked.toString());
            syncSettingToCloud('remember_device', e.target.checked.toString());
            showToast('Device trust ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (filterMessageRequests) {
        const savedFilter = localStorage.getItem('plexichat-filter-message-requests') !== 'false';
        filterMessageRequests.checked = savedFilter;

        filterMessageRequests.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-filter-message-requests', e.target.checked.toString());
            syncSettingToCloud('filter_message_requests', e.target.checked.toString());
            showToast('Message request filtering ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (serverInvitePrivacy) {
        const savedPrivacy = localStorage.getItem('plexichat-server-invite-privacy') || 'everyone';
        serverInvitePrivacy.value = savedPrivacy;

        serverInvitePrivacy.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-server-invite-privacy', e.target.value);
            syncSettingToCloud('server_invite_privacy', e.target.value);
            showToast('Server invite privacy updated', 'success');
        });
    }
}

/**
 * Syncs a setting to the cloud
 * @async
 * @function
 * @name syncSettingToCloud
 */
async function syncSettingToCloud(key, value) {
    try {
        if (window.PlexiAPI && window.PlexiAPI.token) {
            await window.PlexiAPI.updateSettings({ [key]: value });
        }
    } catch (err) {
        console.warn(`Failed to sync setting ${key} to cloud:`, err);
    }
}
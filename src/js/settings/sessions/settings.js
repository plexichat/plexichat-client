/**
 * Settings Module - Session Settings
 * @module settings/sessions/settings
 */

import { syncSettingToCloud } from '../utils.js';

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

        let lastSavedDuration = savedDuration;
        sessionDuration.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const outcome = await syncSettingToCloud('session_duration_hours', requested);
            if (outcome && outcome.ok === false) {
                e.target.value = lastSavedDuration;
                localStorage.setItem('plexichat-session-duration', lastSavedDuration);
                window.showToast('Failed to update session duration', 'error');
                return;
            }
            lastSavedDuration = requested;
            localStorage.setItem('plexichat-session-duration', requested);
            window.showToast('Session duration updated', 'success');
        });
    }

    if (extendOnActivity) {
        const savedExtend = localStorage.getItem('plexichat-extend-session') !== 'false';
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
                localStorage.setItem('plexichat-extend-session', lastSavedExtend.toString());
                window.showToast('Failed to update session settings', 'error');
                return;
            }
            lastSavedExtend = requested;
            localStorage.setItem('plexichat-extend-session', requested.toString());
            window.showToast(
                'Session extension ' + (requested ? 'enabled' : 'disabled'),
                'success',
            );
        });
    }

    if (rememberDevice) {
        const savedRemember = localStorage.getItem('plexichat-remember-device') === 'true';
        rememberDevice.checked = savedRemember;

        let lastSavedRemember = savedRemember;
        rememberDevice.addEventListener('change', async (e) => {
            const requested = e.target.checked;
            const outcome = await syncSettingToCloud('remember_device', requested.toString());
            if (outcome && outcome.ok === false) {
                e.target.checked = lastSavedRemember;
                localStorage.setItem('plexichat-remember-device', lastSavedRemember.toString());
                window.showToast('Failed to update session settings', 'error');
                return;
            }
            lastSavedRemember = requested;
            localStorage.setItem('plexichat-remember-device', requested.toString());
            window.showToast('Device trust ' + (requested ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (filterMessageRequests) {
        const savedFilter = localStorage.getItem('plexichat-filter-message-requests') !== 'false';
        filterMessageRequests.checked = savedFilter;

        let lastSavedFilter = savedFilter;
        filterMessageRequests.addEventListener('change', async (e) => {
            const requested = e.target.checked;
            const outcome = await syncSettingToCloud('filter_message_requests', requested.toString());
            if (outcome && outcome.ok === false) {
                e.target.checked = lastSavedFilter;
                localStorage.setItem('plexichat-filter-message-requests', lastSavedFilter.toString());
                window.showToast('Failed to update session settings', 'error');
                return;
            }
            lastSavedFilter = requested;
            localStorage.setItem('plexichat-filter-message-requests', requested.toString());
            window.showToast(
                'Message request filtering ' + (requested ? 'enabled' : 'disabled'),
                'success',
            );
        });
    }

    if (serverInvitePrivacy) {
        const savedPrivacy = localStorage.getItem('plexichat-server-invite-privacy') || 'everyone';
        serverInvitePrivacy.value = savedPrivacy;

        let lastSavedPrivacy = savedPrivacy;
        serverInvitePrivacy.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const outcome = await syncSettingToCloud('server_invite_privacy', requested);
            if (outcome && outcome.ok === false) {
                e.target.value = lastSavedPrivacy;
                localStorage.setItem('plexichat-server-invite-privacy', lastSavedPrivacy);
                window.showToast('Failed to update server invite privacy', 'error');
                return;
            }
            lastSavedPrivacy = requested;
            localStorage.setItem('plexichat-server-invite-privacy', requested);
            window.showToast('Server invite privacy updated', 'success');
        });
    }
}

// Cloud sync goes through the canonical shared writer re-exported from
// settings/utils.js (ui/theme.js): debounced, messaging-aware, single store.

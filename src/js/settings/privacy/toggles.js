/**
 * Settings Module - Privacy Toggles
 * @module settings/privacy/toggles
 */

import { syncSettingToCloud } from '../utils.js';
import { PlexiAPI } from '../../api.js';

/**
 * Persist a messaging toggle and report the real outcome.
 *
 * These handlers used to fire `updateMessagingSettings` without awaiting it
 * and then toast success unconditionally, so a rejected write (or a 4xx in the
 * body) still told the user the setting had changed. Await the write, revert
 * the control when it is refused, and surface the failure.
 *
 * @param {HTMLInputElement} input - the toggle that changed
 * @param {string} key - messaging-settings field to write
 * @param {string} successMessage - toast text on success
 * @param {(reverted: boolean) => void} [onRevert] - extra revert side effect
 */
async function saveMessagingToggle(input, key, successMessage, onRevert) {
    const requested = input.checked;
    try {
        const result = await PlexiAPI.updateMessagingSettings({ [key]: requested });
        if (result && result.error) {
            throw new Error(result.error.message || String(result.error));
        }
        window.showToast(successMessage, 'success');
    } catch (err) {
        console.warn(`Failed to update messaging setting ${key}:`, err);
        input.checked = !requested;
        if (typeof onRevert === 'function') onRevert(!requested);
        window.showToast('Failed to update settings', 'error');
    }
}

/**
 * Sets up privacy toggle handlers
 * @function
 * @export
 * @name setupPrivacyToggles
 */
export function setupPrivacyToggles() {
    document.getElementById('allow-dms')?.addEventListener('change', async (e) => {
        // Map the boolean toggle onto the server's allow_dms_from enum
        // (everyone | friends | none): enabled -> everyone, disabled ->
        // friends only, matching the UI description.
        const input = e.target;
        const requested = input.checked;
        const allowedFrom = requested ? 'everyone' : 'friends';
        try {
            const result = await PlexiAPI.updateMessagingSettings({ allow_dms_from: allowedFrom });
            if (result && result.error) {
                throw new Error(result.error.message || String(result.error));
            }
            window.showToast('DM settings updated', 'success');
        } catch (err) {
            // Revert the control so it keeps showing the last saved state,
            // mirroring saveMessagingToggle: otherwise a refused write leaves
            // the toggle displaying a value the server never stored.
            console.warn('Failed to update DM settings:', err);
            input.checked = !requested;
            window.showToast('Failed to update DM settings', 'error');
        }
    });

    document.getElementById('allow-friend-requests')?.addEventListener('change', (e) => {
        syncSettingToCloud('allow_friend_requests', e.target.checked.toString());
        window.showToast('Friend request settings updated', 'success');
    });

    document.getElementById('show-activity')?.addEventListener('change', (e) => {
        syncSettingToCloud('show_activity_status', e.target.checked.toString());
        window.showToast('Activity status settings updated', 'success');
    });

    document.getElementById('read-receipts')?.addEventListener('change', (e) => {
        void saveMessagingToggle(
            e.target,
            'read_receipts_enabled',
            'Read receipts ' + (e.target.checked ? 'enabled' : 'disabled'),
        );
    });

    document.getElementById('typing-indicators')?.addEventListener('change', (e) => {
        void saveMessagingToggle(
            e.target,
            'typing_indicators_enabled',
            'Typing indicators ' + (e.target.checked ? 'enabled' : 'disabled'),
        );
    });

    document.getElementById('compact-messages')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        localStorage.setItem('plexichat-compact-messages-enabled', requested.toString());
        void saveMessagingToggle(
            e.target,
            'compact_messages_enabled',
            'Message compaction ' + (requested ? 'enabled' : 'disabled'),
            (reverted) =>
                localStorage.setItem('plexichat-compact-messages-enabled', reverted.toString()),
        );
    });

    document.getElementById('show-online-status')?.addEventListener('change', (e) => {
        syncSettingToCloud('show_online_status', e.target.checked.toString());
        window.showToast('Online status visibility updated', 'success');
    });

    document.getElementById('profile-visibility')?.addEventListener('change', (e) => {
        // SERVER-SIDE MAPPING CONTRACT: the <select id="profile-visibility">
        // in settings.html offers exactly everyone | friends | servers | none
        // and this handler MUST write one of those four strings verbatim via
        // syncSettingToCloud('profile_visibility', ...). The server is
        // authoritative for enforcement at read time: GET /users/{user_id}/profile
        // resolves the stored KV value through _get_profile_visibility()
        // (src/api/routes/features/profiles.py), which normalizes these
        // client-facing values onto its internal enforcement levels and fails
        // safe to the default for anything unrecognized. Do NOT rename or
        // add option values here without updating that server mapping.
        syncSettingToCloud('profile_visibility', e.target.value);
        window.showToast('Profile visibility updated', 'success');
    });
}

/**
 * Sets up default DM behavior settings
 * @function
 * @export
 * @name setupDefaultDMSettings
 */
export function setupDefaultDMSettings() {
    const dmBehaviorSelect = document.getElementById('default-dm-behavior');
    const fixedDmContainer = document.getElementById('fixed-dm-container');
    const fixedDmIdInput = document.getElementById('fixed-dm-id');

    if (!dmBehaviorSelect) return;

    const currentBehavior = localStorage.getItem('plexichat-default-dm-behavior') || 'last';
    dmBehaviorSelect.value = currentBehavior;

    if (fixedDmContainer) {
        fixedDmContainer.classList.toggle('hidden', currentBehavior !== 'fixed');
    }

    if (fixedDmIdInput) {
        fixedDmIdInput.value = localStorage.getItem('plexichat-fixed-dm-id') || '';

        fixedDmIdInput.addEventListener('change', (e) => {
            const val = e.target.value.trim();
            localStorage.setItem('plexichat-fixed-dm-id', val);
            syncSettingToCloud('fixed_dm_id', val);
            window.showToast('Startup conversation ID saved', 'success');
        });
    }

    dmBehaviorSelect.addEventListener('change', (e) => {
        const behavior = e.target.value;
        localStorage.setItem('plexichat-default-dm-behavior', behavior);
        syncSettingToCloud('default_dm_behavior', behavior);

        if (fixedDmContainer) {
            fixedDmContainer.classList.toggle('hidden', behavior !== 'fixed');
        }

        window.showToast('Default DM behavior updated', 'success');
    });
}

/**
 * Sets up telemetry settings
 * @function
 * @export
 * @name setupTelemetrySettings
 */
export function setupTelemetrySettings() {
    const telemetryToggle = document.getElementById('send-telemetry');
    if (!telemetryToggle) return;

    const storedSetting = localStorage.getItem('plexichat-telemetry-enabled');
    // Opt-in: an unset preference counts as disabled, matching PlexiTelemetry.
    const isEnabled = storedSetting === 'true';
    telemetryToggle.checked = isEnabled;

    telemetryToggle.addEventListener('change', (e) => {
        const enabled = e.target.checked;
        localStorage.setItem('plexichat-telemetry-enabled', enabled ? 'true' : 'false');

        if (typeof PlexiTelemetry !== 'undefined') {
            PlexiTelemetry.setEnabled(enabled);
        }

        window.showToast('Telemetry ' + (enabled ? 'enabled' : 'disabled'), 'success');
    });
}
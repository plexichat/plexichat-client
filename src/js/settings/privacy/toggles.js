/**
 * Settings Module - Privacy Toggles
 * @module settings/privacy/toggles
 */

import { syncSettingToCloud, checkedToAllowDmsFrom } from '../utils.js';
import { readLocalSetting, writeLocalSetting } from '../storage.js';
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
 * Persist a generic key-value toggle and report the real outcome.
 *
 * Only the messaging toggles were moved onto the awaited path; these KV
 * handlers still fired the debounced write and toasted success
 * unconditionally, so a refused write left the control showing a value the
 * server never stored. Await the write, revert the control on failure, and
 * surface the error.
 *
 * @param {HTMLInputElement} input - the toggle that changed
 * @param {string} key - setting key to write
 * @param {string} value - value to send
 * @param {string} successMessage - toast text on success
 * @returns {Promise<boolean>} whether the write succeeded
 */
async function saveCloudToggle(input, key, value, successMessage) {
    const previousChecked = !input.checked;
    const outcome = await syncSettingToCloud(key, value);
    if (outcome && outcome.ok === false) {
        input.checked = previousChecked;
        window.showToast('Failed to update settings', 'error');
        return false;
    }
    if (outcome && outcome.unsynced) {
        // The value was applied locally but never reached the server (offline,
        // 5xx, rate limit): keep it and say so instead of claiming success.
        window.showToast('Setting applied on this device but not synced', 'info');
        return true;
    }
    window.showToast(successMessage, 'success');
    return true;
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
        const allowedFrom = checkedToAllowDmsFrom(requested);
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
        void saveCloudToggle(
            e.target,
            'allow_friend_requests',
            e.target.checked.toString(),
            'Friend request settings updated',
        );
    });

    document.getElementById('show-activity')?.addEventListener('change', (e) => {
        void saveCloudToggle(
            e.target,
            'show_activity_status',
            e.target.checked.toString(),
            'Activity status settings updated',
        );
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
        writeLocalSetting('plexichat-compact-messages-enabled', requested.toString());
        void saveMessagingToggle(
            e.target,
            'compact_messages_enabled',
            'Message compaction ' + (requested ? 'enabled' : 'disabled'),
            (reverted) =>
                writeLocalSetting('plexichat-compact-messages-enabled', reverted.toString()),
        );
    });

    document.getElementById('show-online-status')?.addEventListener('change', (e) => {
        void saveCloudToggle(
            e.target,
            'show_online_status',
            e.target.checked.toString(),
            'Online status visibility updated',
        );
    });

    const profileVisibility = document.getElementById('profile-visibility');
    if (profileVisibility) {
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
        let lastSavedVisibility = profileVisibility.value;
        profileVisibility.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const outcome = await syncSettingToCloud('profile_visibility', requested);
            if (outcome && outcome.ok === false) {
                e.target.value = lastSavedVisibility;
                window.showToast('Failed to update profile visibility', 'error');
                return;
            }
            lastSavedVisibility = requested;
            if (outcome && outcome.unsynced) {
                window.showToast(
                    'Profile visibility applied on this device but not synced',
                    'info',
                );
                return;
            }
            window.showToast('Profile visibility updated', 'success');
        });
    }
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

    const currentBehavior = readLocalSetting('plexichat-default-dm-behavior', 'last');
    dmBehaviorSelect.value = currentBehavior;

    if (fixedDmContainer) {
        fixedDmContainer.classList.toggle('hidden', currentBehavior !== 'fixed');
    }

    if (fixedDmIdInput) {
        fixedDmIdInput.value = readLocalSetting('plexichat-fixed-dm-id', '');

        fixedDmIdInput.addEventListener('change', async (e) => {
            const val = e.target.value.trim();
            const previous = readLocalSetting('plexichat-fixed-dm-id', '');
            writeLocalSetting('plexichat-fixed-dm-id', val);
            const outcome = await syncSettingToCloud('fixed_dm_id', val);
            if (outcome && outcome.ok === false) {
                writeLocalSetting('plexichat-fixed-dm-id', previous);
                fixedDmIdInput.value = previous;
                window.showToast('Failed to save startup conversation ID', 'error');
                return;
            }
            if (outcome && outcome.unsynced) {
                window.showToast(
                    'Startup conversation ID saved on this device but not synced',
                    'info',
                );
                return;
            }
            window.showToast('Startup conversation ID saved', 'success');
        });
    }

    dmBehaviorSelect.addEventListener('change', async (e) => {
        const behavior = e.target.value;
        const previous = readLocalSetting('plexichat-default-dm-behavior', 'last');
        writeLocalSetting('plexichat-default-dm-behavior', behavior);

        if (fixedDmContainer) {
            fixedDmContainer.classList.toggle('hidden', behavior !== 'fixed');
        }

        const outcome = await syncSettingToCloud('default_dm_behavior', behavior);
        if (outcome && outcome.ok === false) {
            writeLocalSetting('plexichat-default-dm-behavior', previous);
            dmBehaviorSelect.value = previous;
            if (fixedDmContainer) {
                fixedDmContainer.classList.toggle('hidden', previous !== 'fixed');
            }
            window.showToast('Failed to update default DM behavior', 'error');
            return;
        }

        if (outcome && outcome.unsynced) {
            window.showToast(
                'Default DM behavior applied on this device but not synced',
                'info',
            );
            return;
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

    const storedSetting = readLocalSetting('plexichat-telemetry-enabled');
    // Opt-in: an unset preference counts as disabled, matching PlexiTelemetry.
    const isEnabled = storedSetting === 'true';
    telemetryToggle.checked = isEnabled;

    telemetryToggle.addEventListener('change', (e) => {
        const enabled = e.target.checked;
        // A refused write (blocked storage, quota) must not be reported as a
        // saved choice: the opt-in would silently reset on the next load. Put
        // the control back and leave telemetry untouched instead.
        if (!writeLocalSetting('plexichat-telemetry-enabled', enabled ? 'true' : 'false')) {
            e.target.checked = !enabled;
            window.showToast('Telemetry preference could not be saved in this browser', 'error');
            return;
        }

        if (typeof PlexiTelemetry !== 'undefined') {
            PlexiTelemetry.setEnabled(enabled);
        }

        window.showToast('Telemetry ' + (enabled ? 'enabled' : 'disabled'), 'success');
    });
}
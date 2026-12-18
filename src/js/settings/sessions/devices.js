/**
 * Settings Module - Device management
 * @module settings/sessions/devices
 *
 * Lists the devices the account has signed in from, and lets the user rename
 * or forget one. Trust/untrust is not offered here: the trust routes take a
 * device fingerprint, and `GET /auth/devices` does not return one, so a
 * fingerprint is only available for the device that is signing in.
 * See docs/a136-to-a217-gap-and-build-plan.md.
 */

import { formatDate, settingsEscapeHtml, settingsEscapeAttribute } from '../utils.js';
import { PlexiAPI } from '../../api.js';
// Windowed rendering for the server-controlled device list. Exposes
// window.BoundedList so a hostile/oversized /auth/devices response cannot
// mount one DOM node (and format one date) per device.
import '../../ui/bounded-list.js';

// Monotonic load token: a late /auth/devices response must not overwrite a
// newer load or paint devices for an account that is no longer current.
let latestDevicesLoad = 0;

/**
 * Loads the known devices into `#devices-list`.
 * @async
 * @function
 * @export
 * @name loadDevices
 */
export async function loadDevices() {
    const container = document.getElementById('devices-list');
    if (!container) return;

    const loadToken = ++latestDevicesLoad;
    const loadUserId = globalThis.AppState?.currentUser?.id;
    const result = await PlexiAPI.getDevices();

    if (loadToken !== latestDevicesLoad) return;
    if (globalThis.AppState?.currentUser?.id !== loadUserId) return;

    if (result && result.error) {
        window.BoundedList.dispose(container);
        container.innerHTML = '<p>Unable to load devices.</p>';
        return;
    }

    const devices = Array.isArray(result) ? result : [];

    if (devices.length === 0) {
        window.BoundedList.dispose(container);
        container.innerHTML = '<p class="text-muted">No devices recorded yet. They appear after your next sign-in.</p>';
        return;
    }

    if (!container.dataset.deviceHandlerBound) {
        container.addEventListener('click', (event) => {
            const rename = event.target.closest('.rename-device-btn');
            if (rename) {
                renameDevice(rename.dataset.deviceId, rename.dataset.deviceName || '', rename);
                return;
            }
            const revoke = event.target.closest('.revoke-device-btn');
            if (revoke) {
                revokeDevice(revoke.dataset.deviceId, revoke);
            }
        });
        container.dataset.deviceHandlerBound = 'true';
    }

    // Mount only a bounded window of device rows. The template below is byte
    // for byte the old full render (same static escapers and date formatter),
    // so escaping is unchanged; formatDate is now only called for mounted rows.
    window.BoundedList.render(container, devices, {
        getKey: (device, index) => `device:${index}:${String(device?.id ?? '')}`,
        createItem: (device) => {
            const name = device.name || device.device_type || 'Unknown device';
            const trusted = device.trusted === true;
            const template = document.createElement('template');
            template.innerHTML = `
                <div class="session-item device-item" data-device-id="${settingsEscapeAttribute(device.id)}">
                    <div class="session-info">
                        <div class="session-device">${settingsEscapeHtml(name)}${trusted ? ' <span class="device-trusted">(trusted)</span>' : ''}</div>
                        <div class="session-details">
                            <span>First seen: ${formatDate(device.first_seen_at)}</span>
                            <span>Last seen: ${formatDate(device.last_seen_at)}</span>
                        </div>
                    </div>
                    <div class="device-actions">
                        <button class="btn btn-small rename-device-btn" type="button"
                            data-device-id="${settingsEscapeAttribute(device.id)}"
                            data-device-name="${settingsEscapeAttribute(device.name || '')}">Rename</button>
                        <button class="btn btn-small btn-danger revoke-device-btn" type="button"
                            data-device-id="${settingsEscapeAttribute(device.id)}">Forget</button>
                    </div>
                </div>
            `;
            return template.content.firstElementChild;
        },
    });
}

/**
 * Renames a device after prompting for the new name.
 * @async
 * @function
 * @export
 * @name renameDevice
 */
export async function renameDevice(deviceId, currentName, sourceBtn = null) {
    const btn = sourceBtn || Array.from(document.querySelectorAll('.rename-device-btn'))
        .find((b) => String(b.dataset.deviceId) === String(deviceId));
    // A second click while a rename is in flight must not issue another write.
    if (btn?.disabled) return;
    const name = prompt('Device name:', currentName || '');
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === currentName) return;

    // Disable the control and announce the pending save for the whole round-trip
    // so an impatient double-click cannot fire a second PATCH /auth/devices.
    if (btn) {
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
    }

    try {
        const result = await PlexiAPI.renameDevice(deviceId, trimmed);
        if (result && result.error) {
            window.showToast('Failed to rename device: ' + result.error.message, 'error');
            return;
        }

        window.showToast('Device renamed.', 'success');
        await loadDevices();
    } catch (err) {
        // PlexiAPI.request throws on a fetch failure (it only resolves with
        // `{error}` for HTTP responses). Without this catch a dropped rename
        // was silently swallowed: no toast and no explanation at all.
        window.showToast('Failed to rename device: ' + (err?.message || 'network error'), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.removeAttribute('aria-busy');
        }
    }
}

/**
 * Forgets a device after confirmation.
 * @async
 * @function
 * @export
 * @name revokeDevice
 */
export async function revokeDevice(deviceId, sourceBtn = null) {
    if (!confirm('Forget this device? Every session created from it is revoked and it stops skipping two-factor prompts.')) return;

    // The rebuild in loadDevices() detaches the clicked Forget button. If it
    // held focus, remember its slot so focus can land on a live control
    // afterwards instead of falling to <body>.
    const btn = sourceBtn || Array.from(document.querySelectorAll('.revoke-device-btn'))
        .find((b) => String(b.dataset.deviceId) === String(deviceId));
    // Guard against a double click while the delete is still in flight.
    if (btn?.disabled) return;

    // The rebuild in loadDevices() detaches the clicked Forget button. If it
    // held focus, remember its slot so focus can land on a live control
    // afterwards instead of falling to <body>.
    const hadFocus = btn ? document.activeElement === btn : false;
    const row = btn?.closest('.device-item');
    const list = document.getElementById('devices-list');
    const slot = row && list
        ? Array.prototype.indexOf.call(list.querySelectorAll('.device-item'), row)
        : -1;

    // Keep the button disabled and busy until the write settles; otherwise a
    // second click can schedule two revokes of the same device.
    if (btn) {
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
    }

    try {
        const result = await PlexiAPI.revokeDevice(deviceId);
        if (result && result.error) {
            window.showToast('Failed to forget device: ' + result.error.message, 'error');
            return;
        }

        window.showToast('Device forgotten.', 'success');
        await loadDevices();

        if (hadFocus && list) {
            const rows = list.querySelectorAll('.device-item');
            const nextRow = rows[Math.min(Math.max(slot, 0), rows.length - 1)];
            const nextBtn = nextRow && nextRow.querySelector('.revoke-device-btn');
            if (nextBtn) {
                nextBtn.focus();
            } else {
                // No rows left: keep a focus stop in the list so the keyboard
                // user is not dumped on <body>.
                if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                list.focus();
            }
        }
    } catch (err) {
        // A fetch failure rejects instead of resolving to `{error}`; without
        // this catch the Forget action failed with no feedback whatsoever.
        window.showToast('Failed to forget device: ' + (err?.message || 'network error'), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.removeAttribute('aria-busy');
        }
    }
}

// Attach for backward compatibility with the other settings pages.
window.loadDevices = loadDevices;
window.renameDevice = renameDevice;
window.revokeDevice = revokeDevice;

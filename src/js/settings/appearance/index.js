/**
 * Settings Module - Appearance
 * @module settings/appearance
 */

import { syncSettingToCloud, applyTheme, applyAccentColor, applyLayoutMode } from '../utils.js';
import { readLocalSetting, writeLocalSetting } from '../storage.js';
import { normalizeFontSize, findInputByValue } from './safe-style.js';
import {
    DM_NOTIFICATION_KEY,
    MENTION_NOTIFICATION_KEY,
    DAILY_DIGEST_KEY,
    DM_NOTIFICATION_SETTING,
    MENTION_NOTIFICATION_SETTING,
    DAILY_DIGEST_SETTING,
    readNotificationPreference,
    writeNotificationPreference,
    beginNotificationPreferenceEdit,
    endNotificationPreferenceEdit,
} from '../notification-preferences.js';

// Stable export surface for callers that imported the helper from here before
// it moved to the cycle-free shared module used by the cloud loaders too.
export { notificationPreferenceKey } from '../notification-preferences.js';


/**
 * Persist a browser-wide notification switch locally and apply it to the live
 * NotificationManager so a change made from a settings modal takes effect in
 * the current session, not only after a reload. A refused write fails closed
 * (writeLocalSetting removes the key), so the switch is reverted and the user
 * is told instead of seeing a choice that cannot survive a reload.
 */
function persistBrowserPreference(key, enabled, input, label) {
    if (!writeLocalSetting(key, enabled)) {
        input.checked = !enabled;
        window.showToast(`${label} could not be saved in this browser`, 'error');
        return false;
    }
    const manager = globalThis.window?.NotificationManager;
    if (manager) {
        if (key === 'plexichat-browser-notif') manager.browserEnabled = enabled;
        else manager.soundEnabled = enabled;
    }
    return true;
}


/**
 * Read the browser's live desktop-notification capability.
 *
 * `Notification` is missing in some webviews and older iOS Safari (and in any
 * page served over plain http off-localhost), where showBrowserNotification()
 * can never create an overlay. 'denied' is the other state where the overlay
 * is impossible until the user changes browser settings.
 * @returns {'granted'|'denied'|'default'|'unsupported'}
 */
function desktopNotificationState() {
    const NotificationCtor = globalThis.window?.Notification;
    if (typeof NotificationCtor === 'undefined') return 'unsupported';
    const permission = NotificationCtor.permission;
    return permission === 'granted' || permission === 'denied' ? permission : 'default';
}

/**
 * Mirror the browser's permission state onto the desktop-notification switch
 * and its hint. A switch that reads "on" while the browser blocks (or cannot
 * show) notifications is the same lie the change handler already avoids with
 * its success toast. The stored preference is deliberately left untouched:
 * once the browser allows notifications again, the user's choice still
 * applies.
 * @param {HTMLInputElement|null} input
 * @param {HTMLElement|null} hint
 */
function applyDesktopNotificationState(input, hint) {
    if (!input) return;
    // Keep the switch label's `toggle-disabled` stamp (inputs.css keys the
    // dashed/muted cue on it) in step with the input this helper disables,
    // instead of a :has(input:disabled) scan over every settings toggle.
    const syncToggleDisabledStamp = () => {
        const toggle = typeof input.closest === 'function' ? input.closest('.toggle') : null;
        toggle?.classList?.toggle?.('toggle-disabled', input.disabled === true);
    };
    const state = desktopNotificationState();
    if (state !== 'denied' && state !== 'unsupported') {
        input.disabled = false;
        syncToggleDisabledStamp();
        return;
    }
    input.checked = false;
    input.disabled = true;
    syncToggleDisabledStamp();
    if (hint) {
        hint.textContent = state === 'denied'
            ? 'Desktop notifications are blocked by your browser. Allow them in your browser settings, then reload this page.'
            : 'Desktop notifications are not supported by this browser.';
    }
}


/**
 * Mirror an account notification preference locally, then write it through to
 * the server. When no API is available (offline / node tests) the local mirror
 * is the whole write and is confirmed immediately, like the browser-wide
 * switches. With an API the confirmation waits for the real write outcome so a
 * refused value is never reported as saved.
 */
async function persistNotificationPreference(input, baseKey, settingKey, label, fallback = true) {
    // Mark the control as locally owned before the first await: a cloud
    // settings hydration that started earlier must not copy the fetched value
    // over the choice the user just made (or over one whose write is pending).
    beginNotificationPreferenceEdit(settingKey);
    try {
        const requested = input.checked;
        const previous = readNotificationPreference(baseKey, fallback);
        if (!writeNotificationPreference(baseKey, requested)) {
            input.checked = previous;
            window.showToast(`${label} could not be saved in this browser`, 'error');
            return;
        }
        if (!globalThis.window?.PlexiAPI) {
            window.showToast(`${label} ${requested ? 'enabled' : 'disabled'}`, 'success');
            return;
        }
        const outcome = await syncSettingToCloud(settingKey, requested.toString());
        // Notification preferences are account settings, not local appearance:
        // anything the server did not accept (including an unsynced 5xx) must be
        // reverted so the switch never claims a value the account did not store.
        if (outcome && (outcome.ok === false || outcome.unsynced)) {
            writeNotificationPreference(baseKey, previous);
            input.checked = previous;
            window.showToast(`Failed to update ${label.toLowerCase()}`, 'error');
            return;
        }
        window.showToast(`${label} ${requested ? 'enabled' : 'disabled'}`, 'success');
    } finally {
        // The write settled: later hydration passes may apply the account
        // value again (their own snapshot still protects the ones already in
        // flight).
        endNotificationPreferenceEdit(settingKey);
    }
}


/**
 * Sets up the theme and appearance settings
 * @function
 * @export
 * @name setupTheme
 */
export function setupTheme() {
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', async (e) => {
            const requested = e.target.value;
            // Capture the applied value before the write so a refused write can
            // restore both the DOM attribute and the radio selection.
            const previousTheme = readLocalSetting('plexichat-theme');
            // The utils.js applyTheme applies locally only (it never forwards
            // its save flag to the window bridge's syncToCloud parameter); the
            // cloud write goes through the canonical awaited writer.
            applyTheme(requested, true);
            const outcome = await syncSettingToCloud('theme', requested);
            if (outcome && outcome.ok === false) {
                if (previousTheme) {
                    applyTheme(previousTheme, true);
                    const prevInput = findInputByValue('theme', previousTheme);
                    if (prevInput) prevInput.checked = true;
                }
                window.showToast('Failed to update theme', 'error');
                return;
            }
            if (outcome && outcome.unsynced) {
                window.showToast('Theme applied on this device but not synced', 'info');
                return;
            }
            window.showToast('Theme updated', 'success');
        });
    });

    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const previousAccent = readLocalSetting('plexichat-accent');
            applyAccentColor(requested, true);
            const outcome = await syncSettingToCloud('accent_color', requested);
            if (outcome && outcome.ok === false) {
                if (previousAccent) {
                    applyAccentColor(previousAccent, true);
                    const prevInput = findInputByValue('accent', previousAccent);
                    if (prevInput) prevInput.checked = true;
                }
                window.showToast('Failed to update accent color', 'error');
                return;
            }
            if (outcome && outcome.unsynced) {
                window.showToast('Accent color applied on this device but not synced', 'info');
                return;
            }
            window.showToast('Accent color updated', 'success');
        });
    });

    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    // Track the last saved font size so a refused write can restore it, and
    // keep the pending debounced write so the change handler can report its
    // real outcome instead of toasting success unconditionally.
    let lastSavedFontSize = normalizeFontSize(readLocalSetting('plexichat-font-size', '14'));
    let pendingFontSizeSync = null;
    fontSizeInput?.addEventListener('input', (e) => {
        // A poisoned slider value (or a DOM-tampered one) must never reach
        // the CSS custom property or the cloud writer unvalidated.
        const size = normalizeFontSize(e.target.value);
        if (fontSizeValue) fontSizeValue.textContent = size + 'px';
        document.documentElement.style.setProperty('--font-size-base', size + 'px');
        writeLocalSetting('plexichat-font-size', size);
        // The slider fires input continuously while dragging, but the canonical
        // writer already debounces/coalesces per key and returns a promise for
        // the *real* write outcome. Create that promise here, synchronously, so
        // the `change` handler (which fires the moment the slider is released,
        // before any local timer could run) can await the write for the value
        // the user actually committed. A local setTimeout here used to leave
        // `pendingFontSizeSync` null at `change` time, so a refused value was
        // toasted as "updated" and never reverted.
        pendingFontSizeSync = syncSettingToCloud('font_size', size);
    });

    fontSizeInput?.addEventListener('change', async () => {
        const outcome = pendingFontSizeSync ? await pendingFontSizeSync : { ok: true };
        pendingFontSizeSync = null;
        if (outcome && outcome.ok === false) {
            if (fontSizeInput) fontSizeInput.value = lastSavedFontSize;
            if (fontSizeValue) fontSizeValue.textContent = lastSavedFontSize + 'px';
            document.documentElement.style.setProperty('--font-size-base', lastSavedFontSize + 'px');
            writeLocalSetting('plexichat-font-size', lastSavedFontSize);
            window.showToast('Failed to update font size', 'error');
            return;
        }
        if (fontSizeInput) lastSavedFontSize = normalizeFontSize(fontSizeInput.value);
        if (outcome && outcome.unsynced) {
            window.showToast('Font size applied on this device but not synced', 'info');
            return;
        }
        window.showToast('Font size updated', 'success');
    });

    document.getElementById('compact-mode')?.addEventListener('change', async (e) => {
        const requested = e.target.checked;
        // Apply locally first, exactly like theme, accent, font size and
        // layout: the switch flips instantly, so the density and the local
        // mirror must follow instantly too. Awaiting the debounced cloud
        // write here kept the old layout (and the old stored value) for a
        // second or more while the switch already claimed the new one, and a
        // slow or hanging request left the two out of step indefinitely. The
        // revert below restores both when the server refuses the value.
        document.body.classList.toggle('compact-mode', requested);
        writeLocalSetting('plexichat-compact', requested.toString());
        const outcome = await syncSettingToCloud('compact_mode', requested.toString());
        if (outcome && outcome.ok === false) {
            e.target.checked = !requested;
            document.body.classList.toggle('compact-mode', !requested);
            writeLocalSetting('plexichat-compact', (!requested).toString());
            window.showToast('Failed to update compact mode', 'error');
            return;
        }
        if (outcome && outcome.unsynced) {
            window.showToast('Compact mode applied on this device but not synced', 'info');
            return;
        }
        window.showToast('Compact mode ' + (requested ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('desktop-notifications')?.addEventListener('change', async (e) => {
        const input = e.target;
        const requested = input.checked;
        if (!requested) {
            if (persistBrowserPreference('plexichat-browser-notif', false, input, 'Desktop notifications')) {
                window.showToast('Desktop notifications disabled', 'success');
            }
            return;
        }
        // A "success" toast while the browser has blocked notifications is a
        // lie: showBrowserNotification() refuses to create an overlay unless
        // permission is 'granted'. Ask (once) when it is still undecided, and
        // keep the switch off when the user or the browser says no.
        const hint = document.getElementById('desktop-notifications-hint');
        const state = desktopNotificationState();
        if (state === 'unsupported') {
            // Without the API the switch can never turn anything on, so do not
            // store the preference as enabled either.
            input.checked = false;
            persistBrowserPreference('plexichat-browser-notif', false, input, 'Desktop notifications');
            window.showToast('Desktop notifications are not supported in this browser.', 'error');
            applyDesktopNotificationState(input, hint);
            return;
        }
        if (state === 'denied') {
            input.checked = false;
            persistBrowserPreference('plexichat-browser-notif', false, input, 'Desktop notifications');
            window.showToast(
                'Desktop notifications are blocked in this browser. Allow them in your browser settings first.',
                'error',
            );
            applyDesktopNotificationState(input, hint);
            return;
        }
        if (state === 'default') {
            let permission;
            try {
                permission = await window.Notification.requestPermission();
            } catch {
                permission = 'denied';
            }
            if (permission !== 'granted') {
                input.checked = false;
                persistBrowserPreference('plexichat-browser-notif', false, input, 'Desktop notifications');
                window.showToast('Notification permission was not granted. Desktop notifications stay off.', 'error');
                applyDesktopNotificationState(input, hint);
                return;
            }
        }
        if (persistBrowserPreference('plexichat-browser-notif', true, input, 'Desktop notifications')) {
            window.showToast('Desktop notifications enabled', 'success');
        }
    });

    document.getElementById('notification-sounds')?.addEventListener('change', (e) => {
        if (persistBrowserPreference('plexichat-sound-enabled', e.target.checked, e.target, 'Notification sounds')) {
            window.showToast('Notification sounds ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        }
    });

    // DM and mention preferences are account settings: mirror them locally for
    // an instant toggle, then write through to the cloud. A refused cloud write
    // (or a blocked localStorage) is reported and reverted instead of leaving
    // a switch that looks saved but is not.
    document.getElementById('dm-notifications')?.addEventListener('change', (e) => {
        void persistNotificationPreference(
            e.target, DM_NOTIFICATION_KEY, DM_NOTIFICATION_SETTING, 'Direct message notifications',
        );
    });

    document.getElementById('mention-notifications')?.addEventListener('change', (e) => {
        void persistNotificationPreference(
            e.target, MENTION_NOTIFICATION_KEY, MENTION_NOTIFICATION_SETTING, 'Mention notifications',
        );
    });

    // The daily digest is opt-in: unlike DM/mention it defaults to off, so the
    // revert-on-failure path must capture "off" as the previous value.
    document.getElementById('daily-digest')?.addEventListener('change', (e) => {
        void persistNotificationPreference(
            e.target, DAILY_DIGEST_KEY, DAILY_DIGEST_SETTING, 'Daily digest', false,
        );
    });

    const desktopNotif = document.getElementById('desktop-notifications');
    const soundNotif = document.getElementById('notification-sounds');
    const dmNotif = document.getElementById('dm-notifications');
    const mentionNotif = document.getElementById('mention-notifications');
    const digestNotif = document.getElementById('daily-digest');
    if (desktopNotif) {
        desktopNotif.checked = readLocalSetting('plexichat-browser-notif') !== 'false';
        // A blocked or unsupported browser can never show an overlay, so the
        // switch must not claim desktop notifications are on for it.
        applyDesktopNotificationState(desktopNotif, document.getElementById('desktop-notifications-hint'));
    }
    if (soundNotif) soundNotif.checked = readLocalSetting('plexichat-sound-enabled') !== 'false';
    if (dmNotif) dmNotif.checked = readNotificationPreference(DM_NOTIFICATION_KEY);
    if (mentionNotif) mentionNotif.checked = readNotificationPreference(MENTION_NOTIFICATION_KEY);
    if (digestNotif) digestNotif.checked = readNotificationPreference(DAILY_DIGEST_KEY, false);

    document.getElementById('always-show-timestamps')?.addEventListener('change', async (e) => {
        const requested = e.target.checked;
        const outcome = await syncSettingToCloud('always_show_timestamps', requested.toString());
        if (outcome && outcome.ok === false) {
            e.target.checked = !requested;
            document.body.classList.toggle('hide-timestamps', requested);
            writeLocalSetting('plexichat-hide-timestamps', requested.toString());
            window.showToast('Failed to update timestamp visibility', 'error');
            return;
        }
        document.body.classList.toggle('hide-timestamps', !requested);
        writeLocalSetting('plexichat-hide-timestamps', (!requested).toString());
        if (outcome && outcome.unsynced) {
            window.showToast('Timestamp visibility applied on this device but not synced', 'info');
            return;
        }
        window.showToast('Timestamp visibility updated', 'success');
    });

    const hideTimestamps = readLocalSetting('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);
    const timestampToggle = document.getElementById('always-show-timestamps');
    if (timestampToggle) timestampToggle.checked = !hideTimestamps;

    document.getElementById('collapsible-sidebar')?.addEventListener('change', async (e) => {
        const requested = e.target.checked;
        const outcome = await syncSettingToCloud('collapsible_sidebar', requested.toString());
        if (outcome && outcome.ok === false) {
            e.target.checked = !requested;
            writeLocalSetting('plexichat-collapsible-sidebar', (!requested).toString());
            window.showToast('Failed to update sidebar toggle', 'error');
            return;
        }
        writeLocalSetting('plexichat-collapsible-sidebar', requested.toString());
        if (outcome && outcome.unsynced) {
            window.showToast('Sidebar toggle applied on this device but not synced', 'info');
            return;
        }
        window.showToast(
            'Sidebar toggle ' + (requested ? 'enabled' : 'disabled') + '. Refresh to apply.',
            'success',
        );
    });

    const collapsibleSidebar = readLocalSetting('plexichat-collapsible-sidebar') === 'true';
    const sidebarToggle = document.getElementById('collapsible-sidebar');
    if (sidebarToggle) sidebarToggle.checked = collapsibleSidebar;

    document.querySelectorAll('input[name="layout-mode"]').forEach(input => {
        input.addEventListener('change', async (e) => {
            const requested = e.target.value;
            const previousLayout = readLocalSetting('plexichat-layout-mode');
            applyLayoutMode(requested, true);
            const outcome = await syncSettingToCloud('layout_mode', requested);
            if (outcome && outcome.ok === false) {
                if (previousLayout) {
                    applyLayoutMode(previousLayout, true);
                    const prevInput = findInputByValue('layout-mode', previousLayout);
                    if (prevInput) prevInput.checked = true;
                }
                window.showToast('Failed to update layout mode', 'error');
                return;
            }
            if (outcome && outcome.unsynced) {
                window.showToast('Layout mode applied on this device but not synced', 'info');
                return;
            }
            window.showToast('Layout mode updated', 'success');
        });
    });

    // Any change to an appearance control is the user's decision. Cloud
    // settings are applied over the controls after first paint, so without
    // this a change made in that window was silently overwritten minutes
    // later by the hydration pass (or immediately, for a fast reader).
    const appearanceSection = document.getElementById('appearance-section');
    if (appearanceSection) {
        const markAppearanceDirty = () => {
            window.PLEXICHAT_APPEARANCE_DIRTY = true;
        };
        appearanceSection.addEventListener('change', markAppearanceDirty);
        appearanceSection.addEventListener('input', markAppearanceDirty);
    }

    const layoutMode = readLocalSetting('plexichat-layout-mode', 'next');
    const layoutModeInput = findInputByValue('layout-mode', layoutMode);
    if (layoutModeInput) layoutModeInput.checked = true;
    applyLayoutMode(layoutMode);
}

/**
 * Loads saved theme settings
 * @function
 * @export
 * @name loadSavedTheme
 */
export function loadSavedTheme() {
    const fallbackTheme =
        (window.PlexiTheme && window.PlexiTheme.getDefaultTheme && window.PlexiTheme.getDefaultTheme()) || 'ocean';
    const fallbackAccent =
        (window.PlexiTheme && window.PlexiTheme.getDefaultAccent && window.PlexiTheme.getDefaultAccent()) || '#54a98c';
    const theme = readLocalSetting('plexichat-theme', fallbackTheme);
    const accent = readLocalSetting('plexichat-accent', fallbackAccent);
    const fontSize = normalizeFontSize(readLocalSetting('plexichat-font-size', '14'));
    const compact = readLocalSetting('plexichat-compact') === 'true';

    applyTheme(theme);
    const themeInput = findInputByValue('theme', theme);
    if (themeInput) themeInput.checked = true;

    applyAccentColor(accent);
    const accentInput = findInputByValue('accent', accent);
    if (accentInput) accentInput.checked = true;

    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    if (fontSizeInput) {
        fontSizeInput.value = fontSize;
        if (fontSizeValue) fontSizeValue.textContent = fontSize + 'px';
        document.documentElement.style.setProperty('--font-size-base', fontSize + 'px');
    }

    if (compact) {
        document.body.classList.add('compact-mode');
        const compactInput = document.getElementById('compact-mode');
        if (compactInput) compactInput.checked = true;
    }
}

/**
 * Syncs a setting to the cloud.
 *
 * Canonical shared writer from ui/theme.js (debounced + messaging-aware
 * routing); re-exported so this module's import surface stays stable and no
 * second raw-KV writer can be reintroduced here.
 * @async
 * @function
 * @export
 * @name syncSettingToCloud
 */
export { syncSettingToCloud };
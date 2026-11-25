/**
 * Theme Configuration Module
 * Client-side theme switching with OKLCH-based palette.
 * Extracted from settings.js
 */

// Canonical cloud-sync writer (ui/theme.js): debounced and messaging-aware,
// so toggles like read receipts / typing indicators / message compaction go
// to the validated messaging-settings API instead of the raw KV store.
import { syncSettingToCloud, applyTheme, applyAccentColor, applyLayoutMode } from '../../ui/theme.js';
import { readStorage, writeStorage } from '../../storage.js';
// Theme/accent/layout values are mirrored into storage from the cloud-settings
// API, so they are server-controlled. Interpolating them into a CSS selector
// lets a value such as `x"],[data-x="` break out of the attribute selector:
// at best a SyntaxError that aborts theme loading, at worst a selector that
// matches (and checks) inputs the attacker did not intend. Compare as data
// with the same helper the settings page already uses.
import { findInputByValue, normalizeFontSize } from '../../settings/appearance/safe-style.js';

/**
 * Await the cloud write for `key`, gate the success toast on its real outcome
 * and run `onRevert` when the server refuses the value. Mirrors
 * saveCloudToggle in settings/privacy/toggles.js so a refused write is never
 * reported as saved.
 */
async function persistSetting(key, value, successMessage, errorMessage, onRevert) {
    const outcome = await syncSettingToCloud(key, value);
    if (outcome && outcome.ok === false) {
        if (typeof onRevert === 'function') onRevert();
        window.showToast(errorMessage, 'error');
        return false;
    }
    window.showToast(successMessage, 'success');
    return true;
}

/** Store a browser-wide notification preference and apply it immediately. */
function persistBrowserNotification(key, enabled, input, label) {
    if (!writeStorage(key, enabled)) {
        input.checked = !enabled;
        window.showToast(`${label} could not be saved in this browser`, 'error');
        return false;
    }
    const manager = window.NotificationManager;
    if (manager) {
        if (key === 'plexichat-browser-notif') manager.browserEnabled = enabled;
        else manager.soundEnabled = enabled;
    }
    return true;
}

function loadSavedTheme() {
    const theme = readStorage('plexichat-theme') || (window.PlexiTheme?.getDefaultTheme?.() || 'ocean');
    const accent = readStorage('plexichat-accent') || (window.PlexiTheme?.getDefaultAccent?.() || '#54a98c');
    // font_size is mirrored into localStorage from the server-supplied KV
    // store. Clamp it exactly like the settings page and cloud loaders do;
    // a raw value such as `999999` would blow up every
    // `font-size: var(--font-size-base)` rule, and `14px; background:url(...)`
    // would smuggle declarations into this custom property.
    const fontSize = normalizeFontSize(readStorage('plexichat-font-size'));
    const compact = readStorage('plexichat-compact') === 'true';

    if (typeof applyTheme === 'function') {
        applyTheme(theme);
    }
    const themeInput = findInputByValue('theme', theme);
    if (themeInput) themeInput.checked = true;

    if (typeof applyAccentColor === 'function') {
        applyAccentColor(accent);
    }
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

function setupTheme() {
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', (e) => {
            const requested = e.target.value;
            const previous = readStorage('plexichat-theme');
            applyTheme(requested, false);
            writeStorage('plexichat-theme', requested);
            void persistSetting('theme', requested, 'Theme updated', 'Failed to update theme', () => {
                if (previous) applyTheme(previous);
                writeStorage('plexichat-theme', previous || '');
                const prevInput = findInputByValue('theme', previous);
                if (prevInput) prevInput.checked = true;
            });
        });
    });

    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', (e) => {
            const requested = e.target.value;
            const previous = readStorage('plexichat-accent');
            applyAccentColor(requested, false);
            writeStorage('plexichat-accent', requested);
            void persistSetting('accent_color', requested, 'Accent color updated', 'Failed to update accent color', () => {
                if (previous) applyAccentColor(previous);
                writeStorage('plexichat-accent', previous || '');
                const prevInput = findInputByValue('accent', previous);
                if (prevInput) prevInput.checked = true;
            });
        });
    });

    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    let lastSavedFontSize = normalizeFontSize(readStorage('plexichat-font-size'));
    let pendingFontSizeSync = null;
    fontSizeInput?.addEventListener('input', (e) => {
        // A tampered slider value (or a poisoned stored value) must never
        // reach the CSS custom property or the cloud writer unvalidated.
        const size = normalizeFontSize(e.target.value);
        if (fontSizeValue) fontSizeValue.textContent = size + 'px';
        document.documentElement.style.setProperty('--font-size-base', size + 'px');
        writeStorage('plexichat-font-size', size);
        pendingFontSizeSync = syncSettingToCloud('font_size', size);
    });

    fontSizeInput?.addEventListener('change', async () => {
        const outcome = pendingFontSizeSync ? await pendingFontSizeSync : { ok: true };
        pendingFontSizeSync = null;
        if (outcome && outcome.ok === false) {
            if (fontSizeInput) fontSizeInput.value = lastSavedFontSize;
            if (fontSizeValue) fontSizeValue.textContent = lastSavedFontSize + 'px';
            document.documentElement.style.setProperty('--font-size-base', lastSavedFontSize + 'px');
            writeStorage('plexichat-font-size', lastSavedFontSize);
            window.showToast('Failed to update font size', 'error');
            return;
        }
        if (fontSizeInput) lastSavedFontSize = normalizeFontSize(fontSizeInput.value);
        window.showToast('Font size updated', 'success');
    });

    document.getElementById('compact-mode')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        document.body.classList.toggle('compact-mode', requested);
        writeStorage('plexichat-compact', requested);
        void persistSetting(
            'compact_mode',
            requested.toString(),
            'Compact mode ' + (requested ? 'enabled' : 'disabled'),
            'Failed to update compact mode',
            () => {
                document.body.classList.toggle('compact-mode', !requested);
                writeStorage('plexichat-compact', (!requested).toString());
                e.target.checked = !requested;
            },
        );
    });

    // Notification settings. These are browser-wide preferences; keep the
    // live NotificationManager in step with them so the change takes effect
    // without a reload, and never report "enabled" when the browser has
    // blocked notifications (showBrowserNotification() will not show one).
    document.getElementById('desktop-notifications')?.addEventListener('change', async (e) => {
        const input = e.target;
        const requested = input.checked;
        if (requested && typeof window.Notification !== 'undefined') {
            if (window.Notification.permission === 'denied') {
                input.checked = false;
                persistBrowserNotification('plexichat-browser-notif', false, input, 'Desktop notifications');
                window.showToast(
                    'Desktop notifications are blocked in this browser. Allow them in your browser settings first.',
                    'error',
                );
                return;
            }
            if (window.Notification.permission === 'default') {
                let permission;
                try {
                    permission = await window.Notification.requestPermission();
                } catch {
                    permission = 'denied';
                }
                if (permission !== 'granted') {
                    input.checked = false;
                    persistBrowserNotification('plexichat-browser-notif', false, input, 'Desktop notifications');
                    window.showToast('Notification permission was not granted. Desktop notifications stay off.', 'error');
                    return;
                }
            }
        }
        if (persistBrowserNotification('plexichat-browser-notif', requested, input, 'Desktop notifications')) {
            window.showToast('Desktop notifications ' + (requested ? 'enabled' : 'disabled'), 'success');
        }
    });

    document.getElementById('notification-sounds')?.addEventListener('change', (e) => {
        if (persistBrowserNotification('plexichat-sound-enabled', e.target.checked, e.target, 'Notification sounds')) {
            window.showToast('Notification sounds ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        }
    });

    // Load notification settings
    const desktopNotif = document.getElementById('desktop-notifications');
    const soundNotif = document.getElementById('notification-sounds');
    if (desktopNotif) desktopNotif.checked = readStorage('plexichat-browser-notif') !== 'false';
    if (soundNotif) soundNotif.checked = readStorage('plexichat-sound-enabled') !== 'false';

    // Privacy settings
    document.getElementById('allow-friend-requests')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        void persistSetting('allow_friend_requests', requested.toString(), 'Friend request settings updated', 'Failed to update friend request settings', () => { e.target.checked = !requested; });
    });

    document.getElementById('show-activity')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        void persistSetting('show_activity_status', requested.toString(), 'Activity status settings updated', 'Failed to update activity status settings', () => { e.target.checked = !requested; });
    });

    document.getElementById('read-receipts')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        void persistSetting('read_receipts_enabled', requested.toString(), 'Read receipts ' + (requested ? 'enabled' : 'disabled'), 'Failed to update read receipts', () => { e.target.checked = !requested; });
    });

    document.getElementById('typing-indicators')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        void persistSetting('typing_indicators_enabled', requested.toString(), 'Typing indicators ' + (requested ? 'enabled' : 'disabled'), 'Failed to update typing indicators', () => { e.target.checked = !requested; });
    });

    document.getElementById('compact-messages')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        writeStorage('plexichat-compact-messages-enabled', requested.toString());
        void persistSetting('compact_messages_enabled', requested.toString(), 'Message compaction ' + (requested ? 'enabled' : 'disabled'), 'Failed to update message compaction', () => {
            writeStorage('plexichat-compact-messages-enabled', (!requested).toString());
            e.target.checked = !requested;
        });
    });

    document.getElementById('show-online-status')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        void persistSetting('show_online_status', requested.toString(), 'Online status visibility updated', 'Failed to update online status visibility', () => { e.target.checked = !requested; });
    });

    const profileVisibilitySelect = document.getElementById('profile-visibility');
    // The select's value at setup time is the last value the server accepted.
    let lastSavedVisibility = profileVisibilitySelect ? profileVisibilitySelect.value : null;
    profileVisibilitySelect?.addEventListener('change', (e) => {
        const requested = e.target.value;
        void persistSetting('profile_visibility', requested, 'Profile visibility updated', 'Failed to update profile visibility', () => {
            if (lastSavedVisibility) e.target.value = lastSavedVisibility;
        }).then((ok) => {
            if (ok) lastSavedVisibility = requested;
        });
    });

    // Appearance settings - timestamps
    document.getElementById('always-show-timestamps')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        document.body.classList.toggle('hide-timestamps', !requested);
        writeStorage('plexichat-hide-timestamps', (!requested).toString());
        void persistSetting('always_show_timestamps', requested.toString(), 'Timestamp visibility updated', 'Failed to update timestamp visibility', () => {
            document.body.classList.toggle('hide-timestamps', requested);
            writeStorage('plexichat-hide-timestamps', requested.toString());
            e.target.checked = !requested;
        });
    });

    const hideTimestamps = readStorage('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);
    const timestampToggle = document.getElementById('always-show-timestamps');
    if (timestampToggle) timestampToggle.checked = !hideTimestamps;

    // Collapsible sidebar setting
    document.getElementById('collapsible-sidebar')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        writeStorage('plexichat-collapsible-sidebar', requested.toString());
        void persistSetting('collapsible_sidebar', requested.toString(), 'Sidebar toggle ' + (requested ? 'enabled' : 'disabled') + '. Refresh to apply.', 'Failed to update sidebar toggle', () => {
            writeStorage('plexichat-collapsible-sidebar', (!requested).toString());
            e.target.checked = !requested;
        });
    });

    const collapsibleSidebar = readStorage('plexichat-collapsible-sidebar') === 'true';
    const sidebarToggle = document.getElementById('collapsible-sidebar');
    if (sidebarToggle) sidebarToggle.checked = collapsibleSidebar;

    // Layout mode setting
    document.querySelectorAll('input[name="layout-mode"]').forEach(input => {
        input.addEventListener('change', (e) => {
            const requested = e.target.value;
            const previous = readStorage('plexichat-layout-mode');
            applyLayoutMode(requested, false);
            writeStorage('plexichat-layout-mode', requested);
            void persistSetting('layout_mode', requested, 'Layout mode updated', 'Failed to update layout mode', () => {
                if (previous) applyLayoutMode(previous);
                writeStorage('plexichat-layout-mode', previous || '');
                const prevInput = findInputByValue('layout-mode', previous);
                if (prevInput) prevInput.checked = true;
            });
        });
    });

    const layoutMode = readStorage('plexichat-layout-mode') || 'next';
    const layoutModeInput = findInputByValue('layout-mode', layoutMode);
    if (layoutModeInput) layoutModeInput.checked = true;
    if (typeof applyLayoutMode === 'function') {
        applyLayoutMode(layoutMode);
    }
}

// Attach to window for backward compatibility
window.loadSavedTheme = loadSavedTheme;
window.setupTheme = setupTheme;

// ES module exports
export { loadSavedTheme, setupTheme };

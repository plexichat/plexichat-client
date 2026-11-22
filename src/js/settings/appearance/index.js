/**
 * Settings Module - Appearance
 * @module settings/appearance
 */

import { syncSettingToCloud, applyTheme, applyAccentColor, applyLayoutMode } from '../utils.js';
import { readLocalSetting, writeLocalSetting } from '../storage.js';
import { normalizeFontSize, findInputByValue } from './safe-style.js';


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
    let fontSizeSyncTimer = null;
    fontSizeInput?.addEventListener('input', (e) => {
        // A poisoned slider value (or a DOM-tampered one) must never reach
        // the CSS custom property or the cloud writer unvalidated.
        const size = normalizeFontSize(e.target.value);
        if (fontSizeValue) fontSizeValue.textContent = size + 'px';
        document.documentElement.style.setProperty('--font-size-base', size + 'px');
        writeLocalSetting('plexichat-font-size', size);
        // The slider fires input continuously while dragging; only persist to
        // the server once the value settles, but keep the local preview instant.
        clearTimeout(fontSizeSyncTimer);
        fontSizeSyncTimer = setTimeout(() => {
            pendingFontSizeSync = syncSettingToCloud('font_size', size);
        }, 300);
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
        const outcome = await syncSettingToCloud('compact_mode', requested.toString());
        if (outcome && outcome.ok === false) {
            e.target.checked = !requested;
            document.body.classList.toggle('compact-mode', !requested);
            writeLocalSetting('plexichat-compact', (!requested).toString());
            window.showToast('Failed to update compact mode', 'error');
            return;
        }
        document.body.classList.toggle('compact-mode', requested);
        writeLocalSetting('plexichat-compact', requested.toString());
        if (outcome && outcome.unsynced) {
            window.showToast('Compact mode applied on this device but not synced', 'info');
            return;
        }
        window.showToast('Compact mode ' + (requested ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('desktop-notifications')?.addEventListener('change', (e) => {
        writeLocalSetting('plexichat-browser-notif', e.target.checked);
        if (e.target.checked && 'Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
        window.showToast('Desktop notifications ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('notification-sounds')?.addEventListener('change', (e) => {
        writeLocalSetting('plexichat-sound-enabled', e.target.checked);
        window.showToast('Notification sounds ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    const desktopNotif = document.getElementById('desktop-notifications');
    const soundNotif = document.getElementById('notification-sounds');
    if (desktopNotif) desktopNotif.checked = readLocalSetting('plexichat-browser-notif') !== 'false';
    if (soundNotif) soundNotif.checked = readLocalSetting('plexichat-sound-enabled') !== 'false';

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
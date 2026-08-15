/**
 * Settings Module - Appearance
 * @module settings/appearance
 */

import { showToast } from '../utils.js';
import { applyTheme, applyAccentColor, applyLayoutMode } from '../utils.js';


/**
 * Sets up the theme and appearance settings
 * @function
 * @export
 * @name setupTheme
 */
export function setupTheme() {
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyTheme(e.target.value, true);
            syncSettingToCloud('theme', e.target.value);
            showToast('Theme updated', 'success');
        });
    });

    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyAccentColor(e.target.value, true);
            syncSettingToCloud('accent_color', e.target.value);
            showToast('Accent color updated', 'success');
        });
    });

    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    fontSizeInput?.addEventListener('input', (e) => {
        const size = e.target.value;
        if (fontSizeValue) fontSizeValue.textContent = size + 'px';
        document.documentElement.style.setProperty('--font-size-base', size + 'px');
        localStorage.setItem('plexichat-font-size', size);
        syncSettingToCloud('font_size', size);
    });

    fontSizeInput?.addEventListener('change', () => {
        showToast('Font size updated', 'success');
    });

    document.getElementById('compact-mode')?.addEventListener('change', (e) => {
        document.body.classList.toggle('compact-mode', e.target.checked);
        localStorage.setItem('plexichat-compact', e.target.checked);
        syncSettingToCloud('compact_mode', e.target.checked.toString());
        showToast('Compact mode ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('desktop-notifications')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-browser-notif', e.target.checked);
        if (e.target.checked && 'Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
        showToast('Desktop notifications ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('notification-sounds')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-sound-enabled', e.target.checked);
        showToast('Notification sounds ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    const desktopNotif = document.getElementById('desktop-notifications');
    const soundNotif = document.getElementById('notification-sounds');
    if (desktopNotif) desktopNotif.checked = localStorage.getItem('plexichat-browser-notif') !== 'false';
    if (soundNotif) soundNotif.checked = localStorage.getItem('plexichat-sound-enabled') !== 'false';

    document.getElementById('always-show-timestamps')?.addEventListener('change', (e) => {
        document.body.classList.toggle('hide-timestamps', !e.target.checked);
        localStorage.setItem('plexichat-hide-timestamps', (!e.target.checked).toString());
        syncSettingToCloud('always_show_timestamps', e.target.checked.toString());
        showToast('Timestamp visibility updated', 'success');
    });

    const hideTimestamps = localStorage.getItem('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);
    const timestampToggle = document.getElementById('always-show-timestamps');
    if (timestampToggle) timestampToggle.checked = !hideTimestamps;

    document.getElementById('collapsible-sidebar')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-collapsible-sidebar', e.target.checked.toString());
        syncSettingToCloud('collapsible_sidebar', e.target.checked.toString());
        showToast('Sidebar toggle ' + (e.target.checked ? 'enabled' : 'disabled') + '. Refresh to apply.', 'success');
    });

    const collapsibleSidebar = localStorage.getItem('plexichat-collapsible-sidebar') === 'true';
    const sidebarToggle = document.getElementById('collapsible-sidebar');
    if (sidebarToggle) sidebarToggle.checked = collapsibleSidebar;

    document.querySelectorAll('input[name="layout-mode"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyLayoutMode(e.target.value, true);
            syncSettingToCloud('layout_mode', e.target.value);
            showToast('Layout mode updated', 'success');
        });
    });

    const layoutMode = localStorage.getItem('plexichat-layout-mode') || 'next';
    const layoutModeInput = document.querySelector(`input[name="layout-mode"][value="${layoutMode}"]`);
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
        (window.PlexiTheme && window.PlexiTheme.getDefaultAccent && window.PlexiTheme.getDefaultAccent()) || '#4ade80';
    const theme = localStorage.getItem('plexichat-theme') || fallbackTheme;
    const accent = localStorage.getItem('plexichat-accent') || fallbackAccent;
    const fontSize = localStorage.getItem('plexichat-font-size') || '14';
    const compact = localStorage.getItem('plexichat-compact') === 'true';

    applyTheme(theme);
    const themeInput = document.querySelector(`input[name="theme"][value="${theme}"]`);
    if (themeInput) themeInput.checked = true;

    applyAccentColor(accent);
    const accentInput = document.querySelector(`input[name="accent"][value="${accent}"]`);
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
 * Syncs a setting to the cloud
 * @async
 * @function
 * @export
 * @name syncSettingToCloud
 */
export async function syncSettingToCloud(key, value) {
    try {
        if (window.PlexiAPI && window.PlexiAPI.token) {
            await window.PlexiAPI.updateSettings({ [key]: value });
        }
    } catch (err) {
        console.warn(`Failed to sync setting ${key} to cloud:`, err);
    }
}
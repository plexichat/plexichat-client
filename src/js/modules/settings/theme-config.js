/**
 * Theme Configuration Module
 * Client-side theme switching with OKLCH-based palette.
 * Extracted from settings.js
 */

// Canonical cloud-sync writer (ui/theme.js): debounced and messaging-aware,
// so toggles like read receipts / typing indicators / message compaction go
// to the validated messaging-settings API instead of the raw KV store.
import { syncSettingToCloud, applyTheme, applyAccentColor, applyLayoutMode } from '../../ui/theme.js';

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

function loadSavedTheme() {
    const theme = localStorage.getItem('plexichat-theme') || (window.PlexiTheme?.getDefaultTheme?.() || 'ocean');
    const accent = localStorage.getItem('plexichat-accent') || (window.PlexiTheme?.getDefaultAccent?.() || '#54a98c');
    const fontSize = localStorage.getItem('plexichat-font-size') || '14';
    const compact = localStorage.getItem('plexichat-compact') === 'true';

    if (typeof applyTheme === 'function') {
        applyTheme(theme);
    }
    const themeInput = document.querySelector(`input[name="theme"][value="${theme}"]`);
    if (themeInput) themeInput.checked = true;

    if (typeof applyAccentColor === 'function') {
        applyAccentColor(accent);
    }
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

function setupTheme() {
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', (e) => {
            const requested = e.target.value;
            const previous = localStorage.getItem('plexichat-theme');
            applyTheme(requested, false);
            localStorage.setItem('plexichat-theme', requested);
            void persistSetting('theme', requested, 'Theme updated', 'Failed to update theme', () => {
                if (previous) applyTheme(previous);
                localStorage.setItem('plexichat-theme', previous || '');
                const prevInput = document.querySelector(`input[name="theme"][value="${previous}"]`);
                if (prevInput) prevInput.checked = true;
            });
        });
    });

    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', (e) => {
            const requested = e.target.value;
            const previous = localStorage.getItem('plexichat-accent');
            applyAccentColor(requested, false);
            localStorage.setItem('plexichat-accent', requested);
            void persistSetting('accent_color', requested, 'Accent color updated', 'Failed to update accent color', () => {
                if (previous) applyAccentColor(previous);
                localStorage.setItem('plexichat-accent', previous || '');
                const prevInput = document.querySelector(`input[name="accent"][value="${previous}"]`);
                if (prevInput) prevInput.checked = true;
            });
        });
    });

    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    let lastSavedFontSize = localStorage.getItem('plexichat-font-size') || '14';
    let pendingFontSizeSync = null;
    fontSizeInput?.addEventListener('input', (e) => {
        const size = e.target.value;
        if (fontSizeValue) fontSizeValue.textContent = size + 'px';
        document.documentElement.style.setProperty('--font-size-base', size + 'px');
        localStorage.setItem('plexichat-font-size', size);
        pendingFontSizeSync = syncSettingToCloud('font_size', size);
    });

    fontSizeInput?.addEventListener('change', async () => {
        const outcome = pendingFontSizeSync ? await pendingFontSizeSync : { ok: true };
        pendingFontSizeSync = null;
        if (outcome && outcome.ok === false) {
            if (fontSizeInput) fontSizeInput.value = lastSavedFontSize;
            if (fontSizeValue) fontSizeValue.textContent = lastSavedFontSize + 'px';
            document.documentElement.style.setProperty('--font-size-base', lastSavedFontSize + 'px');
            localStorage.setItem('plexichat-font-size', lastSavedFontSize);
            window.showToast('Failed to update font size', 'error');
            return;
        }
        if (fontSizeInput) lastSavedFontSize = fontSizeInput.value;
        window.showToast('Font size updated', 'success');
    });

    document.getElementById('compact-mode')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        document.body.classList.toggle('compact-mode', requested);
        localStorage.setItem('plexichat-compact', requested);
        void persistSetting(
            'compact_mode',
            requested.toString(),
            'Compact mode ' + (requested ? 'enabled' : 'disabled'),
            'Failed to update compact mode',
            () => {
                document.body.classList.toggle('compact-mode', !requested);
                localStorage.setItem('plexichat-compact', (!requested).toString());
                e.target.checked = !requested;
            },
        );
    });

    // Notification settings
    document.getElementById('desktop-notifications')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-browser-notif', e.target.checked);
        if (e.target.checked && 'Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
        window.showToast('Desktop notifications ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('notification-sounds')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-sound-enabled', e.target.checked);
        window.showToast('Notification sounds ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    // Load notification settings
    const desktopNotif = document.getElementById('desktop-notifications');
    const soundNotif = document.getElementById('notification-sounds');
    if (desktopNotif) desktopNotif.checked = localStorage.getItem('plexichat-browser-notif') !== 'false';
    if (soundNotif) soundNotif.checked = localStorage.getItem('plexichat-sound-enabled') !== 'false';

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
        localStorage.setItem('plexichat-compact-messages-enabled', requested.toString());
        void persistSetting('compact_messages_enabled', requested.toString(), 'Message compaction ' + (requested ? 'enabled' : 'disabled'), 'Failed to update message compaction', () => {
            localStorage.setItem('plexichat-compact-messages-enabled', (!requested).toString());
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
        localStorage.setItem('plexichat-hide-timestamps', (!requested).toString());
        void persistSetting('always_show_timestamps', requested.toString(), 'Timestamp visibility updated', 'Failed to update timestamp visibility', () => {
            document.body.classList.toggle('hide-timestamps', requested);
            localStorage.setItem('plexichat-hide-timestamps', requested.toString());
            e.target.checked = !requested;
        });
    });

    const hideTimestamps = localStorage.getItem('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);
    const timestampToggle = document.getElementById('always-show-timestamps');
    if (timestampToggle) timestampToggle.checked = !hideTimestamps;

    // Collapsible sidebar setting
    document.getElementById('collapsible-sidebar')?.addEventListener('change', (e) => {
        const requested = e.target.checked;
        localStorage.setItem('plexichat-collapsible-sidebar', requested.toString());
        void persistSetting('collapsible_sidebar', requested.toString(), 'Sidebar toggle ' + (requested ? 'enabled' : 'disabled') + '. Refresh to apply.', 'Failed to update sidebar toggle', () => {
            localStorage.setItem('plexichat-collapsible-sidebar', (!requested).toString());
            e.target.checked = !requested;
        });
    });

    const collapsibleSidebar = localStorage.getItem('plexichat-collapsible-sidebar') === 'true';
    const sidebarToggle = document.getElementById('collapsible-sidebar');
    if (sidebarToggle) sidebarToggle.checked = collapsibleSidebar;

    // Layout mode setting
    document.querySelectorAll('input[name="layout-mode"]').forEach(input => {
        input.addEventListener('change', (e) => {
            const requested = e.target.value;
            const previous = localStorage.getItem('plexichat-layout-mode');
            applyLayoutMode(requested, false);
            localStorage.setItem('plexichat-layout-mode', requested);
            void persistSetting('layout_mode', requested, 'Layout mode updated', 'Failed to update layout mode', () => {
                if (previous) applyLayoutMode(previous);
                localStorage.setItem('plexichat-layout-mode', previous || '');
                const prevInput = document.querySelector(`input[name="layout-mode"][value="${previous}"]`);
                if (prevInput) prevInput.checked = true;
            });
        });
    });

    const layoutMode = localStorage.getItem('plexichat-layout-mode') || 'next';
    const layoutModeInput = document.querySelector(`input[name="layout-mode"][value="${layoutMode}"]`);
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

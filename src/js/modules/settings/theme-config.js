/**
 * Theme Configuration Module
 * Client-side theme switching with OKLCH-based palette.
 * Extracted from settings.js
 */

function loadSavedTheme() {
    const theme = localStorage.getItem('plexichat-theme') || 'dark';
    const accent = localStorage.getItem('plexichat-accent') || '#00e6b3';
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
            if (typeof applyTheme === 'function') {
                applyTheme(e.target.value, true);
            }
            showToast('Theme updated', 'success');
        });
    });

    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', (e) => {
            if (typeof applyAccentColor === 'function') {
                applyAccentColor(e.target.value, true);
            }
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
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('font_size', size);
        }
    });

    fontSizeInput?.addEventListener('change', () => {
        showToast('Font size updated', 'success');
    });

    document.getElementById('compact-mode')?.addEventListener('change', (e) => {
        document.body.classList.toggle('compact-mode', e.target.checked);
        localStorage.setItem('plexichat-compact', e.target.checked);
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('compact_mode', e.target.checked.toString());
        }
        showToast('Compact mode ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    // Notification settings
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

    // Load notification settings
    const desktopNotif = document.getElementById('desktop-notifications');
    const soundNotif = document.getElementById('notification-sounds');
    if (desktopNotif) desktopNotif.checked = localStorage.getItem('plexichat-browser-notif') !== 'false';
    if (soundNotif) soundNotif.checked = localStorage.getItem('plexichat-sound-enabled') !== 'false';

    // Privacy settings
    document.getElementById('allow-dms')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('allow_dms_from_server_members', e.target.checked.toString());
        }
        showToast('DM settings updated', 'success');
    });

    document.getElementById('allow-friend-requests')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('allow_friend_requests', e.target.checked.toString());
        }
        showToast('Friend request settings updated', 'success');
    });

    document.getElementById('show-activity')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('show_activity_status', e.target.checked.toString());
        }
        showToast('Activity status settings updated', 'success');
    });

    document.getElementById('read-receipts')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('read_receipts_enabled', e.target.checked.toString());
        }
        showToast('Read receipts ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('typing-indicators')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('typing_indicators_enabled', e.target.checked.toString());
        }
        showToast('Typing indicators ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('compact-messages')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-compact-messages-enabled', e.target.checked.toString());
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('compact_messages_enabled', e.target.checked.toString());
        }
        showToast('Message compaction ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('show-online-status')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('show_online_status', e.target.checked.toString());
        }
        showToast('Online status visibility updated', 'success');
    });

    document.getElementById('profile-visibility')?.addEventListener('change', (e) => {
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('profile_visibility', e.target.value);
        }
        showToast('Profile visibility updated', 'success');
    });

    // Appearance settings - timestamps
    document.getElementById('always-show-timestamps')?.addEventListener('change', (e) => {
        document.body.classList.toggle('hide-timestamps', !e.target.checked);
        localStorage.setItem('plexichat-hide-timestamps', (!e.target.checked).toString());
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('always_show_timestamps', e.target.checked.toString());
        }
        showToast('Timestamp visibility updated', 'success');
    });

    const hideTimestamps = localStorage.getItem('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);
    const timestampToggle = document.getElementById('always-show-timestamps');
    if (timestampToggle) timestampToggle.checked = !hideTimestamps;

    // Collapsible sidebar setting
    document.getElementById('collapsible-sidebar')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-collapsible-sidebar', e.target.checked.toString());
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('collapsible_sidebar', e.target.checked.toString());
        }
        showToast('Sidebar toggle ' + (e.target.checked ? 'enabled' : 'disabled') + '. Refresh to apply.', 'success');
    });

    const collapsibleSidebar = localStorage.getItem('plexichat-collapsible-sidebar') === 'true';
    const sidebarToggle = document.getElementById('collapsible-sidebar');
    if (sidebarToggle) sidebarToggle.checked = collapsibleSidebar;

    // Layout mode setting
    document.querySelectorAll('input[name="layout-mode"]').forEach(input => {
        input.addEventListener('change', (e) => {
            if (typeof applyLayoutMode === 'function') {
                applyLayoutMode(e.target.value, true);
            }
            showToast('Layout mode updated', 'success');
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

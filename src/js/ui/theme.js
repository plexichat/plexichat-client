/**
 * Plexichat UI Utilities - Theme, layout, accent, cloud settings
 */

// F7: cloud settings arrive through the generic stringly-typed KV store,
// but structured endpoints (and older clients) can deliver real booleans.
// A bare `value === 'true'` silently dropped boolean true/false, leaving
// dark mode stuck on whatever the falsy fallback produced.
export function settingFlag(value) {
    if (value === true) return true;
    if (value === false) return false;
    return value === 'true';
}

export function applyTheme(theme, syncToCloud = false) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('plexichat-theme', theme);

    // Sync to cloud if requested (debounced in caller)
    if (syncToCloud && window.PlexiAPI) {
        window.PlexiAPI.setSetting('theme', theme).catch(err => {
            console.warn('Failed to sync theme to cloud:', err);
        });
    }
}

export function applyLayoutMode(mode, syncToCloud = false) {
    if (window.PlexiTheme && typeof window.PlexiTheme.applyLayoutClass === 'function') {
        window.PlexiTheme.applyLayoutClass(document.body, mode);
    } else {
        document.body.classList.remove('theme-classic', 'theme-next', 'theme-mobile');
        document.body.classList.remove('layout-classic', 'layout-next', 'layout-mobile');
        document.body.classList.add('theme-' + mode);
        document.body.classList.add('layout-' + mode);
        document.body.dataset.layoutMode = mode;
    }

    document.documentElement.setAttribute('data-layout-mode', mode);
    localStorage.setItem('plexichat-layout-mode', mode);
    setupSidebarToggle();
    document.dispatchEvent(new CustomEvent('layoutModeChange', { detail: { mode } }));

    // Sync to cloud if requested
    if (syncToCloud && window.PlexiAPI) {
        window.PlexiAPI.setSetting('layout_mode', mode).catch(err => {
            console.warn('Failed to sync layout mode to cloud:', err);
        });
    }
}

export function applyAccentColor(color, syncToCloud = false) {
    const normalized = window.PlexiTheme && typeof window.PlexiTheme.applyAccentVariables === 'function'
        ? window.PlexiTheme.applyAccentVariables(color)
        : color;
    localStorage.setItem('plexichat-accent', normalized);

    // Sync to cloud if requested
    if (syncToCloud && window.PlexiAPI) {
        window.PlexiAPI.setSetting('accent_color', normalized).catch(err => {
            console.warn('Failed to sync accent color to cloud:', err);
        });
    }
}

export function loadSavedTheme() {
    // Load from localStorage first for instant display. Defaults come
    // from theme-init.js so the three sources of truth (theme-init.js,
    // ui.js, settings.js) never drift apart again.
    const fallbackTheme =
        (window.PlexiTheme && window.PlexiTheme.getDefaultTheme && window.PlexiTheme.getDefaultTheme()) || 'ocean';
    const fallbackAccent =
        (window.PlexiTheme && window.PlexiTheme.getDefaultAccent && window.PlexiTheme.getDefaultAccent()) || '#54a98c';
    const fallbackLayout =
        (window.PlexiTheme && window.PlexiTheme.getDefaultLayoutMode && window.PlexiTheme.getDefaultLayoutMode()) || 'next';
    const theme = localStorage.getItem('plexichat-theme') || fallbackTheme;
    const accent = localStorage.getItem('plexichat-accent') || fallbackAccent;
    const layoutMode = localStorage.getItem('plexichat-layout-mode') || fallbackLayout;

    applyTheme(theme);
    applyAccentColor(accent);
    applyLayoutMode(layoutMode);

    // Load timestamp visibility setting
    const hideTimestamps = localStorage.getItem('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);

    // Load compact mode
    const isCompact = localStorage.getItem('plexichat-compact') === 'true';
    document.body.classList.toggle('compact-mode', isCompact);

    // Setup sidebar toggle if enabled
    setupSidebarToggle();
}

/**
 * Setup collapsible sidebar toggle button
 */
export function setupSidebarToggle() {
    const toggleBtn = document.getElementById('sidebar-toggle-btn');
    const channelSidebar = document.querySelector('.channel-sidebar');

    if (!toggleBtn || !channelSidebar) return;

    const isMobileLayout = document.body.classList.contains('mobile-layout') || document.body.dataset.layoutMode === 'mobile';
    if (isMobileLayout) {
        toggleBtn.classList.add('hidden');
        toggleBtn.classList.remove('collapsed');
        channelSidebar.classList.remove('compact');
        return;
    }

    const collapsibleEnabled = localStorage.getItem('plexichat-collapsible-sidebar') === 'true';

    if (collapsibleEnabled) {
        toggleBtn.classList.remove('hidden');

        // Load saved collapsed state
        const isCollapsed = localStorage.getItem('plexichat-sidebar-collapsed') === 'true';
        if (isCollapsed) {
            channelSidebar.classList.add('compact');
            toggleBtn.classList.add('collapsed');
        }

        // Toggle handler - use compact mode
        toggleBtn.onclick = () => {
            const isCompact = channelSidebar.classList.toggle('compact');
            toggleBtn.classList.toggle('collapsed', isCompact);
            localStorage.setItem('plexichat-sidebar-collapsed', isCompact.toString());
            syncSettingToCloud('sidebar_collapsed', isCompact.toString());
        };
    } else {
        toggleBtn.classList.add('hidden');
        channelSidebar.classList.remove('compact');
        toggleBtn.classList.remove('collapsed');
    }
}

export async function loadCloudSettings() {
    // Load settings from cloud and apply if different from local
    if (!window.PlexiAPI) return;

    // Fire off both requests in parallel
    const settingsPromise = window.PlexiAPI.getSettings();
    const messagingPromise = window.PlexiAPI.getMessagingSettings();

    try {
        const result = await settingsPromise;
        if (!result.error) {
            const settings = result.settings || {};

            // Apply cloud theme if different from local
            if (settings.theme && settings.theme !== localStorage.getItem('plexichat-theme')) {
                applyTheme(settings.theme);
                localStorage.setItem('plexichat-theme', settings.theme);
            }

            // Apply cloud accent color if different from local
            if (settings.accent_color && settings.accent_color !== localStorage.getItem('plexichat-accent')) {
                applyAccentColor(settings.accent_color);
                localStorage.setItem('plexichat-accent', settings.accent_color);
            }

            // Apply cloud font size if different from local
            if (settings.font_size && settings.font_size !== localStorage.getItem('plexichat-font-size')) {
                document.documentElement.style.setProperty('--font-size-base', settings.font_size + 'px');
                localStorage.setItem('plexichat-font-size', settings.font_size);
            }

            // Apply cloud compact mode if different from local
            if (settings.compact_mode !== undefined) {
                const isCompact = settingFlag(settings.compact_mode);
                if (isCompact !== (localStorage.getItem('plexichat-compact') === 'true')) {
                    document.body.classList.toggle('compact-mode', isCompact);
                    localStorage.setItem('plexichat-compact', isCompact);
                }
            }

            // Apply cloud timestamp visibility
            if (settings.always_show_timestamps !== undefined) {
                const showTimestamps = settingFlag(settings.always_show_timestamps);
                document.body.classList.toggle('hide-timestamps', !showTimestamps);
                localStorage.setItem('plexichat-hide-timestamps', (!showTimestamps).toString());
            }

            // Apply cloud collapsible sidebar setting
            if (settings.collapsible_sidebar !== undefined) {
                localStorage.setItem('plexichat-collapsible-sidebar', settings.collapsible_sidebar);
                setupSidebarToggle();
            }

            // Apply cloud layout mode
            if (settings.layout_mode && settings.layout_mode !== localStorage.getItem('plexichat-layout-mode')) {
                applyLayoutMode(settings.layout_mode);
                localStorage.setItem('plexichat-layout-mode', settings.layout_mode);
            }

            // Store any other settings for later use
            if (settings.sidebar_collapsed) {
                localStorage.setItem('plexichat-sidebar-collapsed', settings.sidebar_collapsed);
            }

            // Apply cloud DM behavior
            if (settings.default_dm_behavior) {
                localStorage.setItem('plexichat-default-dm-behavior', settings.default_dm_behavior);
            }
            // Snowflake ids must be stored as their exact decimal string; a
            // numeric value would be rounded once it passed through JSON.
            if (settings.fixed_dm_id) {
                localStorage.setItem('plexichat-fixed-dm-id', String(settings.fixed_dm_id));
            }
            if (settings.last_dm_id) {
                localStorage.setItem('plexichat-last-dm', String(settings.last_dm_id));
            }
            if (settings.last_channel_id) {
                localStorage.setItem('plexichat-last-channel-id', String(settings.last_channel_id));
            }

            console.log('Cloud settings loaded');
        }
    } catch (err) {
        console.warn('Failed to load cloud settings:', err);
    }

    try {
        const msgResult = await messagingPromise;
        if (!msgResult.error) {
            // F10: read the published global explicitly. A bare `AppState`
            // identifier throws a ReferenceError inside this try block when
            // state.js has not run yet, silently skipping the messaging
            // settings load (the catch below only logs a generic warning).
            const appState = typeof window !== 'undefined' ? window.AppState : null;
            if (appState) {
                appState.messagingSettings = {
                    read_receipts_enabled: msgResult.read_receipts_enabled ?? true,
                    typing_indicators_enabled: msgResult.typing_indicators_enabled ?? true,
                    compact_messages_enabled: msgResult.compact_messages_enabled ?? true
                };
                console.log('Messaging settings loaded');
            }
        }
    } catch (err) {
        console.warn('Failed to load messaging settings:', err);
    }
}

// Debounced setting sync to avoid too many API calls.
// Single canonical cloud-sync writer: messaging toggles are routed to the
// validated messaging-settings API; everything else goes through the
// coalescing key-value writer. settings/utils.js re-exports this function.
//
// This key set mirrors MESSAGING_SETTING_KEYS in api/settings.js (the single
// source of truth); settings-dual-store-regression.test.mjs pins the two
// lists identical so they cannot diverge again.
const MESSAGING_SETTING_KEYS = new Set([
    'read_receipts_enabled',
    'typing_indicators_enabled',
    'compact_messages_enabled',
    'allow_dms_from',
]);

const _settingSyncTimers = {};

/** Latest unsynced value per key, so a flush can send it immediately. */
const _pendingSyncValues = {};

/**
 * Perform the actual sync for one key. Shared by the debounced path and the
 * unload flush so the two can never diverge.
 * @param {string} key
 * @param {*} value
 */
function _runSettingSync(key, value) {
    const api = typeof window !== 'undefined' ? window.PlexiAPI : null;
    if (!api) return;

    // Messaging settings have their own structured API.
    if (MESSAGING_SETTING_KEYS.has(key)) {
        const data = {};
        if (key === 'allow_dms_from') {
            // Enum string ('everyone' | 'friends' | 'none'): pass through
            // untouched so the server validator sees the real value.
            data[key] = value;
        } else if (value === true || value === 'true') {
            data[key] = true;
        } else if (value === false || value === 'false') {
            data[key] = false;
        } else {
            // Unknown shape: pass through for server-side validation
            // instead of silently coercing to the wrong boolean.
            data[key] = value;
        }
        api.updateMessagingSettings(data).catch(err => {
            console.warn(`Failed to sync messaging setting ${key}:`, err);
        });
    } else {
        // Default to generic key-value store
        api.setSetting(key, value).catch(err => {
            console.warn(`Failed to sync ${key} to cloud:`, err);
        });
    }
}

/**
 * Send every debounced-but-unsent setting now.
 *
 * The debounce is 1s, so changing a setting and then closing the tab (or
 * backgrounding it on mobile, which is the normal way to leave the app) threw
 * the timer away and the change never reached the cloud: it looked saved
 * locally but reverted on the next sign-in from another device.
 */
export function flushPendingSettingSyncs() {
    for (const key of Object.keys(_pendingSyncValues)) {
        const value = _pendingSyncValues[key];
        delete _pendingSyncValues[key];
        if (_settingSyncTimers[key]) {
            clearTimeout(_settingSyncTimers[key]);
            delete _settingSyncTimers[key];
        }
        _runSettingSync(key, value);
    }
}

if (typeof window !== 'undefined' && !window.PLEXICHAT_SYNC_FLUSH_BOUND) {
    window.PLEXICHAT_SYNC_FLUSH_BOUND = true;
    // `visibilitychange` is the reliable one on mobile; `pagehide` covers
    // desktop tab close and bfcache eviction.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushPendingSettingSyncs();
    });
    window.addEventListener('pagehide', flushPendingSettingSyncs);
}

export function syncSettingToCloud(key, value, delay = 1000) {
    if (_settingSyncTimers[key]) {
        clearTimeout(_settingSyncTimers[key]);
    }
    _pendingSyncValues[key] = value;
    _settingSyncTimers[key] = setTimeout(() => {
        delete _settingSyncTimers[key];
        delete _pendingSyncValues[key];
        _runSettingSync(key, value);
    }, delay);
}

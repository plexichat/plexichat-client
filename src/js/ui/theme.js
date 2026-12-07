/**
 * Plexichat UI Utilities - Theme, layout, accent, cloud settings
 */

import { readStorage, writeStorage } from '../storage.js';
import { normalizeFontSize } from '../settings/appearance/safe-style.js';
import {
    DM_NOTIFICATION_KEY,
    MENTION_NOTIFICATION_KEY,
    readNotificationPreference,
    writeNotificationPreference,
} from '../settings/notification-preferences.js';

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
    // Applying an already-persisted value (saved-theme bootstrap, a cloud copy
    // identical to local, a reverted optimistic change) must not issue a
    // synchronous localStorage write. Only persist when the value actually
    // changes so theme-init.js still sees it on the next page load.
    if (readStorage('plexichat-theme') !== theme) {
        writeStorage('plexichat-theme', theme);
    }

    // Sync to cloud if requested via the canonical debounced writer. Returns
    // the write outcome (a promise resolving {ok, error}) so a caller can
    // revert the local apply when the server refuses the value; callers that
    // only apply locally get null.
    if (syncToCloud && window.PlexiAPI) {
        return syncSettingToCloud('theme', theme);
    }
    return null;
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
    // See applyTheme: skip redundant writes for a no-op re-apply.
    if (readStorage('plexichat-layout-mode') !== mode) {
        writeStorage('plexichat-layout-mode', mode);
    }
    setupSidebarToggle();
    document.dispatchEvent(new CustomEvent('layoutModeChange', { detail: { mode } }));

    // Sync to cloud if requested. Returns the write outcome; see applyTheme.
    if (syncToCloud && window.PlexiAPI) {
        return syncSettingToCloud('layout_mode', mode);
    }
    return null;
}

export function applyAccentColor(color, syncToCloud = false) {
    const normalized = window.PlexiTheme && typeof window.PlexiTheme.applyAccentVariables === 'function'
        ? window.PlexiTheme.applyAccentVariables(color)
        : color;
    // See applyTheme: skip redundant writes for a no-op re-apply.
    if (readStorage('plexichat-accent') !== normalized) {
        writeStorage('plexichat-accent', normalized);
    }

    // Sync to cloud if requested. Returns the write outcome; see applyTheme.
    if (syncToCloud && window.PlexiAPI) {
        return syncSettingToCloud('accent_color', normalized);
    }
    return null;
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
    const theme = readStorage('plexichat-theme', fallbackTheme);
    const accent = readStorage('plexichat-accent', fallbackAccent);
    const layoutMode = readStorage('plexichat-layout-mode', fallbackLayout);

    applyTheme(theme);
    applyAccentColor(accent);
    applyLayoutMode(layoutMode);

    // Load timestamp visibility setting
    const hideTimestamps = readStorage('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);

    // Restore the saved font size. The settings slider and both cloud loaders
    // mirror it into localStorage, but nothing re-applied it on the main app:
    // loadCloudSettings only sets it when the server value DIFFERS from local,
    // so an already-synced choice was silently dropped on reload and messages
    // fell back to the 14px CSS default. The stored value is untrusted, so
    // clamp it exactly like the slider and cloud loaders do.
    const storedFontSize = readStorage('plexichat-font-size');
    if (storedFontSize !== null) {
        document.documentElement.style.setProperty(
            '--font-size-base',
            normalizeFontSize(storedFontSize) + 'px',
        );
    }

    // Load compact mode
    const isCompact = readStorage('plexichat-compact') === 'true';
    document.body.classList.toggle('compact-mode', isCompact);

    // Setup sidebar toggle if enabled
    setupSidebarToggle();
}

/**
 * Mirror the sidebar's compact state onto the toggle button. The `.collapsed`
 * class only conveys state visually; without `aria-expanded` assistive tech
 * announced the control as a static "Collapse sidebar" button in both states.
 */
function syncSidebarToggleState(toggleBtn, channelSidebar) {
    const collapsed = channelSidebar.classList.contains('compact');
    toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    const name = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    toggleBtn.setAttribute('aria-label', name);
    toggleBtn.title = name;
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
        syncSidebarToggleState(toggleBtn, channelSidebar);
        return;
    }

    const collapsibleEnabled = readStorage('plexichat-collapsible-sidebar') === 'true';

    if (collapsibleEnabled) {
        toggleBtn.classList.remove('hidden');

        // Load saved collapsed state
        const isCollapsed = readStorage('plexichat-sidebar-collapsed') === 'true';
        if (isCollapsed) {
            channelSidebar.classList.add('compact');
            toggleBtn.classList.add('collapsed');
        }
        syncSidebarToggleState(toggleBtn, channelSidebar);

        // Toggle handler - use compact mode
        toggleBtn.onclick = () => {
            const isCompact = channelSidebar.classList.toggle('compact');
            toggleBtn.classList.toggle('collapsed', isCompact);
            syncSidebarToggleState(toggleBtn, channelSidebar);
            writeStorage('plexichat-sidebar-collapsed', isCompact.toString());
            syncSettingToCloud('sidebar_collapsed', isCompact.toString());
        };
    } else {
        toggleBtn.classList.add('hidden');
        channelSidebar.classList.remove('compact');
        toggleBtn.classList.remove('collapsed');
        syncSidebarToggleState(toggleBtn, channelSidebar);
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
            if (settings.theme && settings.theme !== readStorage('plexichat-theme')) {
                // applyTheme already persists the value; a second writeStorage
                // here was a redundant synchronous localStorage round-trip.
                applyTheme(settings.theme);
            }

            // Apply cloud accent color if different from local
            if (settings.accent_color && settings.accent_color !== readStorage('plexichat-accent')) {
                applyAccentColor(settings.accent_color);
            }

            // Apply cloud font size if different from local. The value comes
            // from the server-supplied KV store, so clamp it to the slider
            // range before it reaches a CSS custom property or localStorage —
            // the settings-page loader runs the exact same guard. A poisoned
            // value such as `999999` would otherwise blow up
            // `font-size: var(--font-size-base)`, and `14px; color:red` would
            // be persisted as a CSS payload.
            if (settings.font_size && settings.font_size !== readStorage('plexichat-font-size')) {
                const fontSize = normalizeFontSize(settings.font_size);
                document.documentElement.style.setProperty('--font-size-base', fontSize + 'px');
                writeStorage('plexichat-font-size', fontSize);
            }

            // Apply cloud compact mode if different from local
            if (settings.compact_mode !== undefined) {
                const isCompact = settingFlag(settings.compact_mode);
                if (isCompact !== (readStorage('plexichat-compact') === 'true')) {
                    document.body.classList.toggle('compact-mode', isCompact);
                    writeStorage('plexichat-compact', isCompact);
                }
            }

            // Apply cloud timestamp visibility
            if (settings.always_show_timestamps !== undefined) {
                const showTimestamps = settingFlag(settings.always_show_timestamps);
                document.body.classList.toggle('hide-timestamps', !showTimestamps);
                writeStorage('plexichat-hide-timestamps', (!showTimestamps).toString());
            }

            // Apply cloud collapsible sidebar setting
            if (settings.collapsible_sidebar !== undefined) {
                writeStorage('plexichat-collapsible-sidebar', settings.collapsible_sidebar);
                setupSidebarToggle();
            }

            // Apply cloud layout mode
            if (settings.layout_mode && settings.layout_mode !== readStorage('plexichat-layout-mode')) {
                applyLayoutMode(settings.layout_mode);
            }

            // Mirror the account's notification preferences so the in-app
            // Settings modal opens on the server's values, not a stale local
            // copy (and never another account's local copy).
            if (settings.dm_notifications !== undefined) {
                const enabled = settingFlag(settings.dm_notifications);
                if (enabled !== readNotificationPreference(DM_NOTIFICATION_KEY)) {
                    writeNotificationPreference(DM_NOTIFICATION_KEY, enabled);
                }
            }
            if (settings.mention_notifications !== undefined) {
                const enabled = settingFlag(settings.mention_notifications);
                if (enabled !== readNotificationPreference(MENTION_NOTIFICATION_KEY)) {
                    writeNotificationPreference(MENTION_NOTIFICATION_KEY, enabled);
                }
            }

            // Store any other settings for later use
            if (settings.sidebar_collapsed) {
                writeStorage('plexichat-sidebar-collapsed', settings.sidebar_collapsed);
            }

            // Apply cloud DM behavior
            if (settings.default_dm_behavior) {
                writeStorage('plexichat-default-dm-behavior', settings.default_dm_behavior);
            }
            // Snowflake ids must be stored as their exact decimal string; a
            // numeric value would be rounded once it passed through JSON.
            if (settings.fixed_dm_id) {
                writeStorage('plexichat-fixed-dm-id', String(settings.fixed_dm_id));
            }
            if (settings.last_dm_id) {
                writeStorage('plexichat-last-dm', String(settings.last_dm_id));
            }
            if (settings.last_channel_id) {
                writeStorage('plexichat-last-channel-id', String(settings.last_channel_id));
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
 * Waiters for a debounced write, per key. `syncSettingToCloud` returns a
 * promise that settles when the coalesced write actually completes, so a
 * caller can revert a control when the server refuses the value.
 */
const _pendingSyncResolvers = {};

/**
 * Account that queued each pending write. These maps are module-level and
 * survive a logout or in-tab account switch, while window.PlexiAPI is
 * re-pointed to the new session. A debounced write queued by user A can
 * therefore fire (or be flushed on pagehide) after user B signs in, silently
 * writing A's value into B's account. Record the owner at queue time and drop
 * any pending write whose owner no longer matches.
 */
const _pendingSyncOwners = {};

// Owner used while no user is known yet. A write queued in that window belongs
// to nobody in particular, so the first account that appears adopts it; a
// write owned by a *different concrete* account is a real account switch and
// must never be applied.
const ANONYMOUS_SYNC_OWNER = 'anonymous';

/** Identity that owns a setting write; 'anonymous' before a user is known. */
function settingsSyncOwner() {
    try {
        const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
        const id = state && state.currentUser ? state.currentUser.id : null;
        return id === null || id === undefined || id === ''
            ? ANONYMOUS_SYNC_OWNER
            : String(id);
    } catch {
        return ANONYMOUS_SYNC_OWNER;
    }
}

function _accountSwitchSyncError() {
    return new Error('Setting sync cancelled: signed-in account changed');
}

/** Settle every waiter for `key` with the write outcome. */
function _settleSettingSync(key, outcome) {
    const waiters = _pendingSyncResolvers[key];
    delete _pendingSyncResolvers[key];
    if (!waiters) return;
    for (const resolve of waiters) resolve(outcome);
}

/**
 * Drop every queued/resolved write that belongs to a different account than
 * `owner`. Waiters settle with a failure so callers never treat a dropped
 * write as persisted and can revert an optimistic UI change. This is the
 * account-switch seam: the new account must never inherit the previous
 * account's pending setting writes.
 */
function _dropStaleSettingSyncs(owner) {
    const keys = new Set([
        ...Object.keys(_pendingSyncValues),
        ...Object.keys(_pendingSyncResolvers),
    ]);
    for (const key of keys) {
        // Only a write that is still waiting to be sent can be classified as
        // stale. A key that is already in flight has had its queued value and
        // owner cleared, so its response will settle the waiters with the real
        // outcome; cancelling it here reverted a setting the user had just
        // changed whenever they touched another control during the request.
        if (!(key in _pendingSyncValues)) continue;
        const queuedOwner = _pendingSyncOwners[key];
        if (queuedOwner === owner) continue;
        if (queuedOwner === ANONYMOUS_SYNC_OWNER) {
            // Queued before the session resolved: nobody owned it, so the
            // account that just appeared adopts it. Dropping these reverted a
            // setting the user changed in the first second after page load.
            _pendingSyncOwners[key] = owner;
            continue;
        }
        if (_settingSyncTimers[key]) {
            clearTimeout(_settingSyncTimers[key]);
            delete _settingSyncTimers[key];
        }
        delete _pendingSyncValues[key];
        delete _pendingSyncOwners[key];
        _settleSettingSync(key, { ok: false, error: _accountSwitchSyncError() });
    }
}

/**
 * Perform the actual sync for one key. Shared by the debounced path and the
 * unload flush so the two can never diverge.
 *
 * Returns a promise that always RESOLVES to `{ ok: boolean, error?: any }`
 * (never rejects): callers can await the real outcome without risking an
 * unhandled rejection from the many fire-and-forget call sites.
 * @param {string} key
 * @param {*} value
 * @returns {Promise<{ok: boolean, error?: *}>}
 */
function _runSettingSync(key, value) {
    // A write that lands before the API finished initialising was sent into a
    // half-built client and rejected, and the caller then reverted a change the
    // user had just made. Wait for readiness first; if initialisation failed,
    // still attempt the write rather than dropping the user's setting.
    const ready = typeof window !== 'undefined' ? window.PLEXICHAT_API_READY : null;
    if (ready && typeof ready.then === 'function') {
        return ready.then(
            () => _sendSettingSync(key, value),
            () => _sendSettingSync(key, value),
        );
    }
    return _sendSettingSync(key, value);
}

/** Perform one setting write against a ready client. */
function _sendSettingSync(key, value) {
    const api = typeof window !== 'undefined' ? window.PlexiAPI : null;
    if (!api) return Promise.resolve({ ok: true });

    // Only a server *refusal* of the value may revert the control. `error.code`
    // carries the HTTP status for a server answer and 0 for a transport
    // failure, so an offline moment, a timeout, a 5xx or a rate limit says
    // nothing about the value the user chose -- reverting on those undid a
    // change that had actually been applied locally. Those outcomes are marked
    // `unsynced` instead: the local value stays, and the next change re-sends.
    const outcomeOf = (result) => {
        if (!result || !result.error) return { ok: true };
        const status = Number(result.error.code);
        const refused =
            Number.isFinite(status) && status >= 400 && status < 500 && status !== 408 && status !== 429;
        if (refused) return { ok: false, refused: true, error: result.error };
        console.warn(`Setting ${key} could not reach the server:`, result.error);
        return { ok: true, unsynced: true, error: result.error };
    };
    const failed = (err) => {
        console.warn(`Failed to sync ${key} to cloud:`, err);
        return { ok: true, unsynced: true, error: err };
    };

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
        return Promise.resolve(api.updateMessagingSettings(data)).then(outcomeOf, failed);
    }
    // Default to generic key-value store
    return Promise.resolve(api.setSetting(key, value)).then(outcomeOf, failed);
}

/**
 * Run the pending write for one key now and settle its waiters.
 * @param {string} key
 */
function _flushSettingSync(key) {
    if (_settingSyncTimers[key]) {
        clearTimeout(_settingSyncTimers[key]);
        delete _settingSyncTimers[key];
    }
    if (!(key in _pendingSyncValues)) {
        // Nothing queued (already flushed); do not leave a waiter hanging.
        _settleSettingSync(key, { ok: true });
        return;
    }
    // A late timer (or an unload flush) must not apply a value that was queued
    // while a different account was signed in — window.PlexiAPI now points at
    // the new account's session, so doing so would leak A's setting to B.
    const queuedOwner = _pendingSyncOwners[key];
    if (queuedOwner !== settingsSyncOwner() && queuedOwner !== ANONYMOUS_SYNC_OWNER) {
        delete _pendingSyncValues[key];
        delete _pendingSyncOwners[key];
        _settleSettingSync(key, { ok: false, error: _accountSwitchSyncError() });
        return;
    }
    const value = _pendingSyncValues[key];
    delete _pendingSyncValues[key];
    delete _pendingSyncOwners[key];
    _runSettingSync(key, value).then(
        (outcome) => _settleSettingSync(key, outcome),
        (err) => _settleSettingSync(key, { ok: false, error: err }),
    );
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
    // Settle any waiters left over from a previous account before flushing the
    // current account's writes; their values must never reach the new session.
    _dropStaleSettingSyncs(settingsSyncOwner());
    for (const key of Object.keys(_pendingSyncValues)) {
        _flushSettingSync(key);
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
    const owner = settingsSyncOwner();
    // The tab's module state survives an in-tab account switch while
    // window.PlexiAPI is re-pointed. Drop the previous account's queued writes
    // before adding this one so they can never be flushed under the new
    // identity. The flush-time owner check is a second, independent guard.
    _dropStaleSettingSyncs(owner);
    // Return a promise for the real write outcome. The debounce may coalesce
    // several calls for the same key; every waiter settles with the outcome of
    // the write that actually runs.
    const settled = new Promise((resolve) => {
        (_pendingSyncResolvers[key] = _pendingSyncResolvers[key] || []).push(resolve);
    });
    if (_settingSyncTimers[key]) {
        clearTimeout(_settingSyncTimers[key]);
    }
    _pendingSyncValues[key] = value;
    _pendingSyncOwners[key] = owner;
    _settingSyncTimers[key] = setTimeout(() => _flushSettingSync(key), delay);
    return settled;
}

/**
 * Drop every pending/coalesced setting write regardless of owner. Exposed so
 * an explicit logout can discard this tab's queued writes before the session
 * is torn down, instead of relying solely on the identity-change detection.
 */
export function resetPendingSettingSyncs() {
    _dropStaleSettingSyncs(/* owner that matches nothing */ Symbol('reset'));
}

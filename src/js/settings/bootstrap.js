/**
 * Settings Module - Bootstrap
 * Initializes all settings sections on DOMContentLoaded
 * @module settings/bootstrap
 */

import { setupNavigation } from './navigation.js';
import { installPersistentNavigation } from './navigation-state.js';
import { setupForms } from './forms.js';
import { setupLogout } from './logout.js';
import { initAccount } from './account/index.js';
import { setupDeleteAccount } from './account/delete.js';
import { setupDataExport } from './account/data-export.js';
import { setupAvatar } from './profile/index.js';
import { load2FAStatus } from './security/twofa.js';
import { loadPasskeys } from './security/passkeys.js';
import { setupPasskeyListeners } from './security/index.js';
import { loadSessions, setupRevokeAllSessions } from './sessions/index.js';
import { loadDevices } from './sessions/devices.js';
import { setupSessionSettings } from './sessions/settings.js';
import { setupTheme, loadSavedTheme } from './appearance/index.js';
import { setupPrivacyToggles, setupDefaultDMSettings, setupTelemetrySettings } from './privacy/toggles.js';
import { initConnection } from './connection/index.js';
import { setupFeedbackForm } from './feedback/index.js';
import { loadApplications, setupApplicationHandlers } from './applications/index.js';
import { loadCloudSettingsForSettingsPage } from './account/cloud-settings.js';
import { PlexiAPI } from '../api.js';
import { setupVoiceSettings } from '../modules/settings/settings-voice.js';
import { initPlexiscribeSettings } from './artifacts/plexiscribe.js';
import { initPlexiscriptSettings } from './artifacts/plexiscript.js';
import { initWhiteboardSettings } from './artifacts/whiteboard.js';
import { initPlexisumSettings } from './artifacts/plexisum.js';
import { initPlexistashSettings } from './artifacts/plexistash.js';
import { renderInlineLoading } from '../ui/loading.js';
import { setupModalCloseHandlers } from '../ui/modal.js';
import { readLocalSetting } from './storage.js';

function paintLoadingPlaceholders(root = document) {
    root.querySelectorAll('[data-loading-label]').forEach((element) => {
        element.innerHTML = renderInlineLoading(element.dataset.loadingLabel || 'Loading...');
    });
}

/**
 * Main initialization function
 * @async
 * @function
 * @export
 * @name init
 */
export async function init() {
    console.log('Settings init() starting...');
    paintLoadingPlaceholders();

    const cfg = window.PLEXICHAT_CONFIG || {};
    const configUrl = (cfg.serverUrl || "").trim();
    const savedApiUrl =
        configUrl ||
        readLocalSetting("plexichat_server_url") ||
        window.PLEXICHAT_DEFAULT_SERVER ||
        window.location.origin;
    if (!window.PLEXICHAT_API_READY) {
        window.PLEXICHAT_API_READY = PlexiAPI.init(savedApiUrl, null);
    }

    if (typeof loadServerCapabilities === 'function') {
        window.loadServerCapabilities();
    }

    try {
        installPersistentNavigation(setupNavigation);
        console.log('Navigation setup complete');
    } catch (e) {
        console.error('Error setting up navigation:', e);
    }

    try {
        // Bind the shared Escape/Tab handlers before setupForms(). The settings
        // page never did, so dialogs opened through openModal() had no Escape
        // dismissal and no Tab trap. forms.js then leaves overlay / [data-close]
        // dismissal to this central handler (and routes #edit-modal's unsaved
        // guard through closeModal's _mayClose veto).
        setupModalCloseHandlers();
        setupForms();
        setupDeleteAccount();
        setupDataExport();
        setupLogout();
        setupAvatar();
        console.log('UI handlers setup complete');
    } catch (e) {
        console.error('Error setting up UI handlers:', e);
    }

    try {
        // Use the settings appearance module, not the global
        // window.loadSavedTheme (ui/theme.js). The global applies the theme
        // but never syncs the settings page's theme/accent radio inputs, so
        // saved preferences showed the right theme with unchecked controls.
        loadSavedTheme();
        console.log('Theme loaded');
    } catch (e) {
        console.error('Error loading theme:', e);
    }

    // Bind the appearance handlers before the first network await. The section
    // is visible and clickable as soon as the page is parsed, so a click that
    // lands while init() is still waiting on the API moves the control but is
    // never stored or synced -- the saved value stayed at the boot default.
    try {
        setupTheme();
        console.log('Theme handlers bound');
    } catch (e) {
        console.error('Error setting up theme:', e);
    }

    if (window.PLEXICHAT_API_READY && typeof window.PLEXICHAT_API_READY.then === 'function') {
        try {
            await window.PLEXICHAT_API_READY;
            console.log('API ready');
        } catch (e) {
            console.error('API init failed:', e);
        }
    }

    try {
        await initAccount();
        console.log('User loaded');
    } catch (e) {
        console.error('Error loading user:', e);
    }

    try {
        const savedStatus = readLocalSetting('plexichat-connected-status', 'online');
        const presenceSelect = document.getElementById('presence-status');
        if (presenceSelect) {
            presenceSelect.value = savedStatus;
        }
    } catch (e) {
        console.error('Error loading presence preference:', e);
    }

    try {
        await loadCloudSettingsForSettingsPage();
    } catch (e) {
        console.error('Error loading cloud settings:', e);
    }

    try {
        await load2FAStatus();
    } catch (e) {
        console.error('Error loading 2FA status:', e);
    }

    try {
        const appsSection = document.getElementById('applications-section');
        if (appsSection && appsSection.classList.contains('active') && typeof loadApplications === 'function') {
            loadApplications();
        }
    } catch (e) {
        console.error('Error loading applications:', e);
    }

    try {
        await loadSessions();
    } catch (e) {
        console.error('Error loading sessions:', e);
    }

    try {
        // #devices-list carries a "Loading devices..." placeholder; without
        // this call the Known Devices section (rename / forget) never loads.
        await loadDevices();
    } catch (e) {
        console.error('Error loading devices:', e);
    }

    try {
        setupRevokeAllSessions();
    } catch (e) {
        console.error('Error setting up revoke-all sessions:', e);
    }

    try {
        initConnection();
    } catch (e) {
        console.error('Error loading server config:', e);
    }

    try {
        setupSessionSettings();
    } catch (e) {
        console.error('Error setting up session settings:', e);
    }

    try {
        setupPrivacyToggles();
        setupDefaultDMSettings();
        setupTelemetrySettings();
    } catch (e) {
        console.error('Error setting up privacy:', e);
    }

    try {
        setupPasskeyListeners();
        if (window.location.hash === '#security') {
            loadPasskeys();
        }
    } catch (e) {
        console.error('Error setting up passkeys:', e);
    }

    try {
        setupFeedbackForm();
    } catch (e) {
        console.error('Error setting up feedback form:', e);
    }

    try {
        setupApplicationHandlers();
    } catch (e) {
        console.error('Error setting up applications:', e);
    }

    try {
        setupVoiceSettings();
    } catch (e) {
        console.error('Error setting up voice settings:', e);
    }

    try {
      if (typeof initPlexiscribeSettings === 'function') initPlexiscribeSettings();
      if (typeof initPlexiscriptSettings === 'function') initPlexiscriptSettings();
      if (typeof initWhiteboardSettings === 'function') initWhiteboardSettings();
      if (typeof initPlexisumSettings === 'function') initPlexisumSettings();
      if (typeof initPlexistashSettings === 'function') initPlexistashSettings();
    } catch (e) {
      console.error('Error setting up artifact settings:', e);
    }

    console.log('Settings initialization complete');
}

// Auto-initialize on DOMContentLoaded
document.addEventListener('DOMContentLoaded', init);
/**
 * Settings Module - Main Entry Point
 * @module settings
 */

import { initAccount } from './account/index.js';
import { setupDeleteAccount } from './account/delete.js';
import { setupDataExport } from './account/data-export.js';
import { setupAvatar } from './profile/index.js';
import { setupTheme } from './appearance/index.js';
import { loadSessions } from './sessions/index.js';
import { loadDevices } from './sessions/devices.js';
import { loadServerConfig, checkConnection } from './connection/index.js';
import { loadApplications } from './applications/index.js';
import { setupNavigation } from './navigation.js';
import { setupForms } from './forms.js';
import { setupLogout } from './logout.js';
import { loadCloudSettingsForSettingsPage } from './account/cloud-settings.js';
import { readLocalSetting } from './storage.js';

/**
 * Main initialization function
 * @async
 * @function
 * @export
 * @name init
 */
export async function init() {
    console.log('Settings init() starting...');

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
    if (window.PLEXICHAT_API_READY && typeof window.PLEXICHAT_API_READY.then === 'function') {
        await window.PLEXICHAT_API_READY;
    }

    if (typeof loadServerCapabilities === 'function') {
        window.loadServerCapabilities();
    }

    try {
        setupNavigation();
        console.log('Navigation setup complete');
    } catch (e) {
        console.error('Error setting up navigation:', e);
    }

    try {
        setupForms();
        setupDeleteAccount();
        setupDataExport();
        setupLogout();
        setupTheme();
        setupAvatar();
        console.log('UI handlers setup complete');
    } catch (e) {
        console.error('Error setting up UI handlers:', e);
    }

    try {
        window.loadSavedTheme();
        console.log('Theme loaded');
    } catch (e) {
        console.error('Error loading theme:', e);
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
        await loadDevices();
    } catch (e) {
        console.error('Error loading devices:', e);
    }

    try {
        loadServerConfig();
        checkConnection();
    } catch (e) {
        console.error('Error loading server config:', e);
    }
}

// Re-export all functions for backward compatibility
export {
    initAccount,
    loadUser,
    updateAccountDisplay,
    currentUser,
    setCurrentUser
} from './account/index.js';

export { setupDeleteAccount } from './account/delete.js';
export { setupDataExport } from './account/data-export.js';
export { loadCloudSettingsForSettingsPage } from './account/cloud-settings.js';

export { setupAvatar } from './profile/index.js';
export { showEditModal, handleEditSubmit } from './profile/edit.js';
export { handleStatusSubmit, handlePresenceSubmit, copyUserId } from './profile/status.js';

export {
    initSecurity,
    load2FAStatus,
    startEnable2FA,
    doEnable2FA,
    showDisable2FA,
    cancelDisable2FA,
    handleDisable2FA,
    handleConfirm2FA,
    handleCancel2FA,
    setupPasskeyListeners
} from './security/index.js';

export {
    loadPasskeys,
    showAddPasskeyModal,
    hideAddPasskeyModal,
    handleAddPasskey,
    revokePasskey,
    renamePasskey
} from './security/passkeys.js';

export {
    loadSessions,
    revokeSession,
    revokeAllSessions,
    setupRevokeAllSessions
} from './sessions/index.js';

export { setupSessionSettings } from './sessions/settings.js';

export { loadDevices, renameDevice, revokeDevice } from './sessions/devices.js';

export {
    setupTheme,
    loadSavedTheme,
    syncSettingToCloud
} from './appearance/index.js';

export {
    setupPrivacyToggles,
    setupDefaultDMSettings,
    setupTelemetrySettings
} from './privacy/toggles.js';

export {
    initConnection,
    loadServerConfig,
    checkConnection,
    setupServerConfigForm,
    setupCheckConnectionButton
} from './connection/index.js';

export { setupFeedbackForm, loadFeedbackStatus } from './feedback/index.js';
export { loadApplications, setupApplicationHandlers } from './applications/index.js';

export { initPlexiscribeSettings } from './artifacts/plexiscribe.js';
export { initPlexiscriptSettings } from './artifacts/plexiscript.js';
export { initWhiteboardSettings } from './artifacts/whiteboard.js';
export { initPlexisumSettings } from './artifacts/plexisum.js';

export {
    showToast,
    formatDate,
    parseUserAgent,
    settingsEscapeHtml,
    settingsEscapeAttribute,
    renderSpinner,
    sanitizeUrl,
    renderInlineLoading
} from './utils.js';

export { init as initSettings } from './bootstrap.js';
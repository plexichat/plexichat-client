/**
 * Plexichat Web Client - Settings Page
 */

let currentUser = null;

const settingsEscapeHtml = typeof escapeHtml === 'function'
    ? escapeHtml
    : (text) => {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    };

const settingsEscapeAttribute = typeof escapeAttribute === 'function'
    ? escapeAttribute
    : (value) => String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

// These will be populated after DOM is ready
let sections = null;
var navLinks = null;

document.addEventListener('DOMContentLoaded', init);

async function init() {
    console.log('Settings init() starting...');

    // Initialize PlexiAPI from saved server URL (same as app.js does)
    const cfg = window.PLEXICHAT_CONFIG || {};
    const configUrl = (cfg.serverUrl || "").trim();
    const savedApiUrl =
        configUrl ||
        localStorage.getItem("plexichat_server_url") ||
        window.PLEXICHAT_DEFAULT_SERVER ||
        "";
    if (savedApiUrl && !window.PLEXICHAT_API_READY) {
        PlexiAPI.init(savedApiUrl, null);
    }

    // Load system capabilities early
    if (typeof loadServerCapabilities === 'function') {
        loadServerCapabilities();
    }

    // Setup navigation FIRST - this is critical for the page to work
    try {
        setupNavigation();
        console.log('Navigation setup complete');
    } catch (e) {
        console.error('Error setting up navigation:', e);
    }

    // Setup forms and other UI handlers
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
        loadSavedTheme();
        console.log('Theme loaded');
    } catch (e) {
        console.error('Error loading theme:', e);
    }

    // Wait for PlexiAPI to be initialized. PLEXICHAT_API_READY may be
    // a promise (new behaviour) or `undefined` (legacy / not yet
    // initialised). Awaiting `undefined` is a no-op so the existing
    // behaviour is preserved.
    if (window.PLEXICHAT_API_READY && typeof window.PLEXICHAT_API_READY.then === 'function') {
        try {
            await window.PLEXICHAT_API_READY;
            console.log('API ready');
        } catch (e) {
            console.error('API init failed:', e);
            // Don't return - continue with setup even if API fails
        }
    }

    // Load user data
    try {
        await loadUser();
        console.log('User loaded');
    } catch (e) {
        console.error('Error loading user:', e);
    }

    // Initialize presence status dropdown with saved preference
    try {
        const savedStatus = localStorage.getItem('plexichat-connected-status') || 'online';
        const presenceSelect = document.getElementById('presence-status');
        if (presenceSelect) {
            presenceSelect.value = savedStatus;
        }
    } catch (e) {
        console.error('Error loading presence preference:', e);
    }

    // Load cloud settings after user is authenticated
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
        // Check if applications section should be loaded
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
        loadServerConfig();
        checkConnection();
    } catch (e) {
        console.error('Error loading server config:', e);
    }
}

async function loadCloudSettingsForSettingsPage() {
    // Load settings from cloud and update UI
    try {
        const result = await PlexiAPI.getSettings();
        // Don't treat errors as fatal here, just log them
        if (result && result.error) {
            console.warn('Failed to fetch cloud settings:', result.error);
            return;
        }

        const settings = result?.settings || {};

        // Apply cloud theme
        if (settings.theme) {
            applyTheme(settings.theme);
            localStorage.setItem('plexichat-theme', settings.theme);
            const themeInput = document.querySelector(`input[name="theme"][value="${settings.theme}"]`);
            if (themeInput) themeInput.checked = true;
        }

        // Apply cloud accent color
        if (settings.accent_color) {
            applyAccentColor(settings.accent_color);
            localStorage.setItem('plexichat-accent', settings.accent_color);
            const accentInput = document.querySelector(`input[name="accent"][value="${settings.accent_color}"]`);
            if (accentInput) accentInput.checked = true;
        }

        // Apply cloud font size
        if (settings.font_size) {
            const fontSizeInput = document.getElementById('font-size');
            const fontSizeValue = document.getElementById('font-size-value');
            if (fontSizeInput) {
                fontSizeInput.value = settings.font_size;
                if (fontSizeValue) fontSizeValue.textContent = settings.font_size + 'px';
                document.documentElement.style.setProperty('--font-size-base', settings.font_size + 'px');
                localStorage.setItem('plexichat-font-size', settings.font_size);
            }
        }

        // Apply cloud compact mode
        if (settings.compact_mode !== undefined) {
            const isCompact = settings.compact_mode === 'true';
            document.body.classList.toggle('compact-mode', isCompact);
            localStorage.setItem('plexichat-compact', isCompact);
            const compactInput = document.getElementById('compact-mode');
            if (compactInput) compactInput.checked = isCompact;
        }

        // Apply cloud timestamp visibility
        if (settings.always_show_timestamps !== undefined) {
            const showTimestamps = settings.always_show_timestamps === 'true';
            document.body.classList.toggle('hide-timestamps', !showTimestamps);
            localStorage.setItem('plexichat-hide-timestamps', (!showTimestamps).toString());
            const timestampInput = document.getElementById('always-show-timestamps');
            if (timestampInput) timestampInput.checked = showTimestamps;
        }

        // Apply cloud collapsible sidebar
        if (settings.collapsible_sidebar !== undefined) {
            const collapsible = settings.collapsible_sidebar === 'true';
            localStorage.setItem('plexichat-collapsible-sidebar', collapsible);
            const sidebarInput = document.getElementById('collapsible-sidebar');
            if (sidebarInput) sidebarInput.checked = collapsible;
        }

        // Apply cloud layout mode
        if (settings.layout_mode) {
            applyLayoutMode(settings.layout_mode);
            localStorage.setItem('plexichat-layout-mode', settings.layout_mode);
            const layoutModeInput = document.querySelector(`input[name="layout-mode"][value="${settings.layout_mode}"]`);
            if (layoutModeInput) layoutModeInput.checked = true;
        }

        // Apply privacy settings to UI
        if (settings.allow_dms_from_server_members !== undefined) {
            const allowDms = settings.allow_dms_from_server_members === 'true';
            const dmInput = document.getElementById('allow-dms');
            if (dmInput) dmInput.checked = allowDms;
        }

        if (settings.allow_friend_requests !== undefined) {
            const allowFr = settings.allow_friend_requests === 'true';
            const frInput = document.getElementById('allow-friend-requests');
            if (frInput) frInput.checked = allowFr;
        }

        if (settings.show_activity_status !== undefined) {
            const showActivity = settings.show_activity_status === 'true';
            const activityInput = document.getElementById('show-activity');
            if (activityInput) activityInput.checked = showActivity;
        }

        if (settings.read_receipts_enabled !== undefined) {
            const readReceipts = settings.read_receipts_enabled === 'true';
            const rrInput = document.getElementById('read-receipts');
            if (rrInput) rrInput.checked = readReceipts;
        }

        if (settings.typing_indicators_enabled !== undefined) {
            const typingInd = settings.typing_indicators_enabled === 'true';
            const tiInput = document.getElementById('typing-indicators');
            if (tiInput) tiInput.checked = typingInd;
        }

        if (settings.show_online_status !== undefined) {
            const showOnline = settings.show_online_status === 'true';
            const onlineInput = document.getElementById('show-online-status');
            if (onlineInput) onlineInput.checked = showOnline;
        }

        if (settings.profile_visibility) {
            const pvSelect = document.getElementById('profile-visibility');
            if (pvSelect) pvSelect.value = settings.profile_visibility;
        }

        // Apply cloud DM behavior
        if (settings.default_dm_behavior) {
            localStorage.setItem('plexichat-default-dm-behavior', settings.default_dm_behavior);
            const dmbSelect = document.getElementById('default-dm-behavior');
            if (dmbSelect) {
                dmbSelect.value = settings.default_dm_behavior;
                const fixedDmContainer = document.getElementById('fixed-dm-container');
                if (fixedDmContainer) {
                    fixedDmContainer.classList.toggle('hidden', settings.default_dm_behavior !== 'fixed');
                }
            }
        }
        if (settings.fixed_dm_id) {
            localStorage.setItem('plexichat-fixed-dm-id', settings.fixed_dm_id);
            const fdmiInput = document.getElementById('fixed-dm-id');
            if (fdmiInput) fdmiInput.value = settings.fixed_dm_id;
        }

        console.log('Cloud settings loaded for settings page');
    } catch (err) {
        console.warn('Failed to load cloud settings:', err);
    }

    // Load messaging settings specifically
    try {
        const msgResult = await PlexiAPI.getMessagingSettings();
        if (msgResult && !msgResult.error) {
            if (msgResult.read_receipts_enabled !== undefined) {
                const rrInput = document.getElementById('read-receipts');
                if (rrInput) rrInput.checked = msgResult.read_receipts_enabled;
            }
            if (msgResult.typing_indicators_enabled !== undefined) {
                const tiInput = document.getElementById('typing-indicators');
                if (tiInput) tiInput.checked = msgResult.typing_indicators_enabled;
            }
            if (msgResult.compact_messages_enabled !== undefined) {
                const cmInput = document.getElementById('compact-messages');
                if (cmInput) cmInput.checked = msgResult.compact_messages_enabled;
            }
        } else {
            // Fallback to localStorage if API fails or hasn't loaded yet
            const cmInput = document.getElementById('compact-messages');
            if (cmInput) cmInput.checked = localStorage.getItem('plexichat-compact-messages-enabled') !== 'false';
        }
    } catch (err) {
        console.warn('Failed to load messaging settings:', err);
    }
}

function loadSavedTheme() {
    // Defaults come from theme-init.js (single source of truth).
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

async function loadUser() {
    try {
        console.log('Loading user data...');
        const result = await PlexiAPI.getMe(false);
        console.log('User API response:', result);

        if (result.error) {
            // Only redirect on auth errors (401, 403)
            if (result.error.code === 401 || result.error.code === 403) {
                handleAuthFailure('Settings auth failed: ' + result.error.message);
                return;
            }
            // For other errors, show toast but don't redirect
            console.error('Failed to load user:', result.error);
            showToast('Failed to load user data: ' + (result.error.message || 'Unknown error'), 'error');
            return;
        }

        // Handle both direct response and wrapped response
        currentUser = result.user || result;
        console.log('Current user set to:', currentUser);
        updateAccountDisplay();
    } catch (err) {
        console.error('Exception loading user:', err);
        showToast('Network error loading user data', 'error');
    }
}

function updateAccountDisplay() {
    if (!currentUser) {
        console.warn('updateAccountDisplay called but currentUser is null');
        return;
    }

    console.log('Updating account display with:', currentUser);

    const usernameEl = document.getElementById('account-username');
    const emailEl = document.getElementById('account-email');
    const idEl = document.getElementById('account-id');

    if (usernameEl) usernameEl.textContent = currentUser.username || 'Unknown';
    if (emailEl) emailEl.textContent = currentUser.email || 'Not set';
    if (idEl) idEl.textContent = currentUser.id || 'Unknown';

    const avatar = document.getElementById('account-avatar');
    if (avatar) {
        // Use renderAvatar for consistent avatar loading (fetches from avatar API)
        if (typeof renderAvatar === 'function') {
            renderAvatar(avatar, currentUser);
        } else {
            // Fallback if renderAvatar not available
            const color = typeof getAvatarColor === 'function'
                ? getAvatarColor(currentUser.id)
                : '#4ade80';
            avatar.style.background = color;
            avatar.style.backgroundImage = 'none';
        }
    }
}

async function load2FAStatus() {
    const status2fa = document.getElementById('2fa-status');
    if (status2fa) status2fa.innerHTML = renderInlineLoading('Loading 2FA status...');
    const result = await PlexiAPI.get2FAStatus();
    const setupBtn = document.getElementById('setup-2fa-btn');

    if (result.error) {
        status2fa.textContent = 'Unable to load 2FA status.';
        status2fa.className = '';
        return;
    }

    const isEnabled = result.enabled || currentUser?.totp_enabled;

    if (isEnabled) {
        status2fa.textContent = 'Two-factor authentication is enabled. Your account is more secure.';
        status2fa.className = 'status-enabled';
        setupBtn.textContent = 'Disable 2FA';
        setupBtn.className = 'btn btn-danger';
        setupBtn.onclick = showDisable2FA;
    } else {
        status2fa.textContent = 'Two-factor authentication is not enabled. Enable it for extra security.';
        status2fa.className = 'status-disabled';
        setupBtn.textContent = 'Enable 2FA';
        setupBtn.className = 'btn btn-secondary';
        setupBtn.onclick = startEnable2FA;
    }
}

async function startEnable2FA() {
    // Show password input modal instead of browser prompt
    showEditModal('2fa-password');
}

async function doEnable2FA(password) {
    if (!password) return;

    const result = await PlexiAPI.enable2FA(password);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password';
        else if (result.error.code === 409) errorMsg = '2FA is already enabled';
        showToast(errorMsg, 'error');
        return;
    }

    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-setup-container').classList.remove('hidden');

    const qrImg = document.getElementById('2fa-qr-code');
    // Generate QR code from URI using QR code API
    if (result.qr_uri) {
        const qrContainer = qrImg.parentElement;
        if (qrContainer) {
            // Use a QR code generation API to create the image
            const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=200x200&data=${encodeURIComponent(result.qr_uri)}`;
            qrContainer.innerHTML = `
                <img src="${sanitizeUrl(qrApiUrl)}" alt="2FA QR Code" class="settings-qr-image">
            `;
        }
    }

    if (result.secret) {
        document.getElementById('2fa-secret').textContent = result.secret;
    }

    if (result.backup_codes && result.backup_codes.length > 0) {
        const backupSection = document.getElementById('backup-codes-section');
        const backupList = document.getElementById('backup-codes-list');
        backupSection.classList.remove('hidden');
        backupList.innerHTML = result.backup_codes.map(code => `<code>${escapeHtml(code)}</code>`).join('');
    }
}

document.getElementById('confirm-2fa-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('2fa-confirm-code').value.trim();
    const error = document.getElementById('2fa-error');

    if (!code || code.length !== 6) {
        error.textContent = 'Please enter a 6-digit code from your authenticator app';
        return;
    }

    const result = await PlexiAPI.confirm2FA(code);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid code. Make sure you entered the code from your authenticator app.';
        else if (result.error.code === 400) errorMsg = 'Invalid code format';
        error.textContent = errorMsg;
        return;
    }

    showToast('Two-factor authentication enabled successfully!', 'success');
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    error.textContent = '';

    if (currentUser) currentUser.totp_enabled = true;
    await load2FAStatus();
});

document.getElementById('cancel-2fa-btn')?.addEventListener('click', () => {
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    document.getElementById('2fa-error').textContent = '';
});

function showDisable2FA() {
    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-disable-container').classList.remove('hidden');
}

document.getElementById('disable-2fa-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('disable-2fa-password').value;
    const code = document.getElementById('disable-2fa-code').value.trim();
    const error = document.getElementById('disable-2fa-error');

    if (!password) {
        error.textContent = 'Password is required';
        return;
    }

    if (!code) {
        error.textContent = '2FA code is required';
        return;
    }

    const result = await PlexiAPI.disable2FA(password, code);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid password or 2FA code';
        else if (result.error.code === 400) errorMsg = 'Invalid request';
        error.textContent = errorMsg;
        return;
    }

    showToast('Two-factor authentication disabled.', 'success');
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('disable-2fa-password').value = '';
    document.getElementById('disable-2fa-code').value = '';
    error.textContent = '';

    if (currentUser) currentUser.totp_enabled = false;
    await load2FAStatus();
});

document.getElementById('cancel-disable-2fa-btn')?.addEventListener('click', () => {
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('disable-2fa-password').value = '';
    document.getElementById('disable-2fa-code').value = '';
    document.getElementById('disable-2fa-error').textContent = '';
});

async function loadSessions() {
    const result = await PlexiAPI.getSessions();
    const container = document.getElementById('sessions-list');

    if (result.error) {
        container.innerHTML = '<p>Unable to load sessions.</p>';
        return;
    }

    const sessions = Array.isArray(result) ? result : [];

    if (sessions.length === 0) {
        container.innerHTML = '<p>No active sessions found.</p>';
        return;
    }

    if (!container.dataset.revokeHandlerBound) {
        container.addEventListener('click', (event) => {
            const button = event.target.closest('.revoke-session-btn');
            if (!button) return;
            revokeSession(button.dataset.sessionId);
        });
        container.dataset.revokeHandlerBound = 'true';
    }

    container.innerHTML = sessions.map(session => {
        const isCurrent = session.current === true;
        const deviceName = parseUserAgent(session.user_agent) || session.device || 'Unknown Device';
        return `
            <div class="session-item ${isCurrent ? 'current' : ''}" data-session-id="${settingsEscapeAttribute(session.id)}">
                <div class="session-info">
                    <div class="session-device">${settingsEscapeHtml(deviceName)}${isCurrent ? ' (Current)' : ''}</div>
                    <div class="session-details">
                        <span>IP: ${settingsEscapeHtml(session.ip_address || session.ip || 'Unknown')}</span>
                        <span>Last active: ${formatDate(session.last_activity || session.last_used)}</span>
                    </div>
                </div>
                ${!isCurrent ? `<button class="btn btn-small btn-danger revoke-session-btn" type="button" data-session-id="${settingsEscapeAttribute(session.id)}">Revoke</button>` : ''}
            </div>
        `;
    }).join('');
}

async function revokeSession(sessionId) {
    if (!confirm('Revoke this session? The device will be logged out.')) return;

    const btn = document.querySelector(`[data-session-id="${sessionId}"]`);
    if (btn) { btn.disabled = true; btn.innerHTML = renderSpinner('sm'); }

    try {
        const result = await PlexiAPI.revokeSession(sessionId);
        if (result.error) {
            showToast('Failed to revoke session: ' + result.error.message, 'error');
            return;
        }

        showToast('Session revoked successfully.', 'success');
        await loadSessions();
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.originalText || 'Revoke'; }
    }
}

document.getElementById('revoke-all-sessions-btn')?.addEventListener('click', async () => {
    if (!confirm('Revoke all other sessions? All other devices will be logged out.')) return;

    const result = await PlexiAPI.request('POST', '/auth/sessions/revoke-all', { except_current: true });
    if (result.error) {
        showToast('Failed to revoke sessions: ' + result.error.message, 'error');
        return;
    }

    showToast('All other sessions revoked.', 'success');
    await loadSessions();
});

function loadServerConfig() {
    const serverAddressInput = document.getElementById('server-address');
    if (!serverAddressInput) return;

    const cfg = window.PLEXICHAT_CONFIG || {};
    const configuredUrl = (cfg.serverUrl || '').trim();
    const hideField = cfg.hideServerField === true;
    const savedAddress = localStorage.getItem('plexichat-server-address');
    const currentApiUrl = window.PLEXICHAT_API_URL || 'http://localhost:8000';

    serverAddressInput.placeholder = currentApiUrl.replace('/api/v1', '');
    serverAddressInput.value = configuredUrl || savedAddress || '';

    if (configuredUrl) {
        localStorage.setItem('plexichat_server_url', configuredUrl);
    }

    if (hideField) {
        serverAddressInput.disabled = true;
        const form = document.getElementById('server-config-form');
        const submitBtn = form?.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.style.display = 'none';
    }
}

document.getElementById('server-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const cfg = window.PLEXICHAT_CONFIG || {};
    const configuredUrl = (cfg.serverUrl || '').trim();
    const hideField = cfg.hideServerField === true;
    if (hideField && configuredUrl) {
        return;
    }

    let address = document.getElementById('server-address').value.trim();

    if (address) {
        if (!address.startsWith('http://') && !address.startsWith('https://')) {
            address = 'https://' + address;
        }
        address = address.replace(/\/+$/, '');

        if (address.startsWith('http://')) {
            const httpsAddress = address.replace('http://', 'https://');
            showToast('Testing HTTPS connection...', 'info');

            try {
                const response = await fetch(httpsAddress + '/api/v1/health', {
                    method: 'GET',
                    mode: 'cors',
                    signal: AbortSignal.timeout(5000)
                });
                if (response.ok) {
                    address = httpsAddress;
                    showToast('HTTPS available, using secure connection', 'success');
                }
            } catch {
                showToast('HTTPS not available, using HTTP (insecure)', 'warning');
            }
        }

        localStorage.setItem('plexichat-server-address', address);
        showToast('Server address saved. Reconnecting...', 'success');
        setTimeout(() => window.location.reload(), 1000);
    } else {
        localStorage.removeItem('plexichat-server-address');
        showToast('Server address cleared.', 'success');
    }
});

async function checkConnection() {
    const indicator = document.getElementById('connection-indicator');
    const statusText = document.getElementById('connection-status-text');
    const serverInput = document.getElementById('server-address');

    if (!indicator || !statusText) return;

    indicator.className = 'status-indicator checking';
    statusText.textContent = 'Checking...';

    // If there's a custom server address entered, test that instead
    let testUrl = null;
    if (serverInput && serverInput.value.trim()) {
        let addr = serverInput.value.trim();
        if (!addr.startsWith('http://') && !addr.startsWith('https://')) {
            addr = 'https://' + addr;
        }
        addr = addr.replace(/\/+$/, '');
        testUrl = addr + '/api/v1/health';
    }

    try {
        let result;
        if (testUrl) {
            // Test custom URL directly
            const response = await fetch(testUrl, {
                method: 'GET',
                mode: 'cors',
                signal: AbortSignal.timeout(10000)
            });
            if (response.ok) {
                result = await response.json();
            } else {
                result = { error: { message: `HTTP ${response.status}` } };
            }
        } else {
            result = await PlexiAPI.getHealth();
        }

        if (result.error) {
            indicator.className = 'status-indicator offline';
            statusText.textContent = 'Disconnected - ' + (result.error.message || 'Connection failed');
        } else {
            indicator.className = 'status-indicator online';
            // Get version info
            let versionStr = 'unknown';
            if (testUrl) {
                try {
                    const versionUrl = testUrl.replace('/health', '/version');
                    const versionResp = await fetch(versionUrl, { mode: 'cors', signal: AbortSignal.timeout(5000) });
                    if (versionResp.ok) {
                        const versionData = await versionResp.json();
                        versionStr = versionData.version?.string || versionData.version || 'unknown';
                    }
                } catch { }
            } else {
                const versionResult = await PlexiAPI.getVersion();
                versionStr = versionResult.version?.string || versionResult.version || 'unknown';
            }
            statusText.textContent = `Connected - Server version: ${versionStr}`;
        }
    } catch (e) {
        indicator.className = 'status-indicator offline';
        statusText.textContent = 'Disconnected - ' + (e.message || 'Connection failed');
    }
}

document.getElementById('check-connection-btn')?.addEventListener('click', checkConnection);

function setupNavigation() {
    // Query DOM elements now that DOM is ready
    sections = document.querySelectorAll('.settings-section');
    navLinks = document.querySelectorAll('.settings-nav a[data-section]');

    console.log('setupNavigation: found', navLinks.length, 'nav links and', sections.length, 'sections');

    if (navLinks.length === 0) {
        console.error('No nav links found!');
        return;
    }

    navLinks.forEach((link) => {
        console.log('Adding handler to:', link.dataset.section);
        link.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const section = link.dataset.section;
            console.log('Clicked:', section);

            // Update nav active state
            navLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');

            // Update section visibility
            sections.forEach(s => s.classList.remove('active'));
            const targetSection = document.getElementById(`${section}-section`);
            if (targetSection) {
                targetSection.classList.add('active');
                console.log('Activated section:', targetSection.id);
            } else {
                console.error('Section not found:', `${section}-section`);
            }

            // Close mobile sidebar after selecting a section
            if (document.body.classList.contains('mobile-layout')) {
                const sidebar = document.querySelector('.settings-sidebar');
                const overlay = document.querySelector('.mobile-overlay');
                if (sidebar) sidebar.classList.remove('open');
                if (overlay) overlay.classList.remove('active');
            }
        });
    });
}

function setupForms() {
    document.querySelectorAll('[data-edit]').forEach(btn => {
        btn.addEventListener('click', () => {
            const field = btn.dataset.edit;
            showEditModal(field);
        });
    });

    document.getElementById('edit-form')?.addEventListener('submit', handleEditSubmit);
    document.getElementById('status-form')?.addEventListener('submit', handleStatusSubmit);
    document.getElementById('status-emoji-btn')?.addEventListener('click', (e) => {
        const rect = e.target.getBoundingClientRect();
        if (typeof window.EmojiPicker !== 'undefined') {
            window.EmojiPicker.show(rect.left, rect.top, (emoji) => {
                const input = document.getElementById('custom-emoji');
                if (input) input.value = emoji;
            });
        }
    });
    document.getElementById('presence-form')?.addEventListener('submit', handlePresenceSubmit);
    document.getElementById('change-password-btn')?.addEventListener('click', showPasswordModal);
    document.getElementById('copy-user-id-btn')?.addEventListener('click', copyUserId);

    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            btn.closest('.modal')?.classList.add('hidden');
        });
    });

    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', () => {
            overlay.closest('.modal')?.classList.add('hidden');
        });
    });
}

function setupDeleteAccount() {
    const deleteBtn = document.getElementById('delete-account-btn');
    const modal = document.getElementById('delete-account-modal');
    const form = document.getElementById('delete-account-form');
    const twofaGroup = document.getElementById('delete-2fa-group');
    const error = document.getElementById('delete-account-error');

    if (!deleteBtn || !modal || !form) return;

    deleteBtn.addEventListener('click', () => {
        // Clear previous state
        form.reset();
        error.textContent = '';

        // Check if user has 2FA enabled to show/hide the field
        if (twofaGroup) {
            twofaGroup.style.display = currentUser?.totp_enabled ? 'block' : 'none';
        }

        modal.classList.remove('hidden');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const password = document.getElementById('delete-password').value;
        const code = document.getElementById('delete-2fa-code').value.trim();
        const submitBtn = form.querySelector('button[type="submit"]');

        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Confirm Deletion';
        submitBtn.innerHTML = renderSpinner('sm') + ' Scheduling Deletion...';
        error.textContent = '';

        try {
            const result = await PlexiAPI.deleteAccount(password, code || null);

            if (result.error) {
                let errorMsg = result.error.message;
                if (result.error.code === 401) errorMsg = 'Invalid password or 2FA code';
                else if (result.error.code === 400) errorMsg = 'Validation failed: ' + result.error.message;
                error.textContent = errorMsg;
                submitBtn.disabled = false;
                submitBtn.textContent = 'Confirm Deletion';
            } else {
                showToast('Account scheduled for deletion. Logging out...', 'success');
                modal.classList.add('hidden');

                // Redirect to logout after a short delay
                setTimeout(() => {
                    localStorage.removeItem('plexichat-token');
                    window.location.replace('/login?deleted=1');
                }, 2000);
            }
        } catch {
            error.textContent = 'Failed to schedule deletion. Please try again.';
            submitBtn.disabled = false;
            submitBtn.textContent = 'Confirm Deletion';
        }
    });
}

const DATA_EXPORT_STATUS_LABELS = {
    pending: 'Pending',
    approved: 'Approved',
    generating: 'Generating',
    ready: 'Ready',
    downloaded: 'Downloaded',
    failed: 'Failed',
    cancelled: 'Cancelled',
    denied: 'Denied',
    expired: 'Expired',
};

function dataExportFormatBytes(bytes) {
    if (bytes == null || isNaN(bytes)) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function dataExportFormatDate(unixSeconds) {
    if (!unixSeconds) return '—';
    try {
        return new Date(unixSeconds * 1000).toLocaleString();
    } catch {
        return '—';
    }
}

function dataExportSaveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);
}

async function setupDataExport() {
    const requestBtn = document.getElementById('request-data-export-btn');
    const refreshBtn = document.getElementById('refresh-data-export-btn');
    const modal = document.getElementById('data-export-modal');
    const form = document.getElementById('data-export-form');
    const list = document.getElementById('data-export-list');
    const hint = document.getElementById('data-export-rate-limit-info');
    const error = document.getElementById('data-export-error');

    if (!requestBtn || !modal || !form || !list) return;

    async function refreshList() {
        if (!list) return;
        list.innerHTML = `<div class="data-export-hint">${renderMenuLoading('Loading exports...')}</div>`;
        try {
            const result = await PlexiAPI.getDataExports();
            if (result?.error) {
                list.innerHTML = '';
                if (hint) {
                    hint.textContent =
                        result.error.message || 'Failed to load exports.';
                }
                return;
            }
            const requests = Array.isArray(result?.requests) ? result.requests : [];
            renderExports(requests);
            updateRateLimitHint(requests);
        } catch (err) {
            list.innerHTML = '';
            if (hint) hint.textContent = 'Failed to load exports.';
            console.error('Failed to refresh data exports:', err);
        }
    }

    function updateRateLimitHint(requests) {
        if (!hint) return;
        const nowSec = Math.floor(Date.now() / 1000);
        const oneDayAgo = nowSec - 86400;
        const recent = requests.find(
            (r) => r.requested_at && r.requested_at >= oneDayAgo &&
                ['pending', 'approved', 'generating', 'ready', 'downloaded'].includes(r.status),
        );
        if (recent) {
            const remaining = recent.requested_at + 86400 - nowSec;
            const hours = Math.floor(remaining / 3600);
            const minutes = Math.floor((remaining % 3600) / 60);
            hint.textContent =
                `You can request another export in ~${hours}h ${minutes}m (rate limit: 1 per 24 hours).`;
        } else {
            hint.textContent = 'You can request a new export at any time.';
        }
    }

    function renderExports(requests) {
        list.innerHTML = '';
        if (!requests.length) {
            const empty = document.createElement('div');
            empty.className = 'data-export-hint';
            empty.textContent = 'You have not requested any data exports yet.';
            list.appendChild(empty);
            return;
        }
        for (const req of requests) {
            list.appendChild(renderExportItem(req));
        }
    }

    function renderExportItem(req) {
        const item = document.createElement('div');
        item.className = 'data-export-item';
        item.dataset.requestId = String(req.id);

        const meta = document.createElement('div');
        meta.className = 'data-export-item-meta';

        const title = document.createElement('strong');
        title.textContent = `Export #${req.id} · ${(req.format || 'json').toUpperCase()}`;
        meta.appendChild(title);

        const status = document.createElement('span');
        const statusKey = (req.status || 'pending').toLowerCase();
        status.className = `data-export-status ${statusKey}`;
        status.textContent = DATA_EXPORT_STATUS_LABELS[statusKey] || statusKey;
        meta.appendChild(status);

        const requested = document.createElement('small');
        requested.textContent = `Requested: ${dataExportFormatDate(req.requested_at)}`;
        meta.appendChild(requested);

        if (req.completed_at) {
            const completed = document.createElement('small');
            completed.textContent = `Completed: ${dataExportFormatDate(req.completed_at)}`;
            meta.appendChild(completed);
        }
        if (req.expires_at && (statusKey === 'ready' || statusKey === 'downloaded')) {
            const expires = document.createElement('small');
            expires.textContent = `Expires: ${dataExportFormatDate(req.expires_at)}`;
            meta.appendChild(expires);
        }
        if (req.file_size_bytes) {
            const size = document.createElement('small');
            size.textContent = `Size: ${dataExportFormatBytes(req.file_size_bytes)}`;
            meta.appendChild(size);
        }

        item.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'data-export-item-actions';

        if (statusKey === 'ready' || statusKey === 'downloaded') {
            const dl = document.createElement('button');
            dl.className = 'btn btn-primary btn-small';
            dl.textContent = statusKey === 'ready' ? 'Download' : 'Download Again';
            dl.addEventListener('click', () => handleDownload(req));
            actions.appendChild(dl);
        }

        if (['pending', 'approved', 'generating'].includes(statusKey)) {
            const cancel = document.createElement('button');
            cancel.className = 'btn btn-secondary btn-small';
            cancel.textContent = 'Cancel';
            cancel.addEventListener('click', () => handleCancel(req));
            actions.appendChild(cancel);
        }

        item.appendChild(actions);
        return item;
    }

    async function handleDownload(req) {
        try {
            if (typeof showToast === 'function') {
                showToast('Preparing download…', 'info');
            }
            const result = await PlexiAPI.downloadDataExport(req.id);
            if (result?.error) {
                if (typeof showToast === 'function') {
                    showToast(
                        result.error.message || 'Download failed',
                        'error',
                    );
                }
                return;
            }
            const filename = result.filename || `dsar_export_${req.id}.${req.format || 'json'}`;
            dataExportSaveBlob(result.blob, filename);
            if (typeof showToast === 'function') {
                showToast('Download started', 'success');
            }
            // Re-fetch the list so the status updates to "downloaded"
            await refreshList();
        } catch (err) {
            console.error('Download failed:', err);
            if (typeof showToast === 'function') {
                showToast('Download failed', 'error');
            }
        }
    }

    async function handleCancel(req) {
        if (!confirm(`Cancel export request #${req.id}?`)) return;
        try {
            const result = await PlexiAPI.cancelDataExport(req.id);
            if (result?.error) {
                if (typeof showToast === 'function') {
                    showToast(
                        result.error.message || 'Failed to cancel export',
                        'error',
                    );
                }
                return;
            }
            if (typeof showToast === 'function') {
                showToast('Export cancelled', 'success');
            }
            await refreshList();
        } catch (err) {
            console.error('Cancel failed:', err);
            if (typeof showToast === 'function') {
                showToast('Cancel failed', 'error');
            }
        }
    }

    requestBtn.addEventListener('click', () => {
        form.reset();
        if (error) error.textContent = '';
        modal.classList.remove('hidden');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const password = document.getElementById('data-export-password').value;
        const format = document.getElementById('data-export-format').value || 'json';
        const submitBtn = form.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Submit Request';
        submitBtn.innerHTML = renderSpinner('sm') + ' Submitting…';
        if (error) error.textContent = '';

        try {
            const result = await PlexiAPI.requestDataExport(password, format);
            if (result?.error) {
                let msg = result.error.message || 'Failed to submit request';
                if (result.error.code === 429) {
                    msg =
                        'You can only request one export every 24 hours. Please try again later.';
                } else if (result.error.code === 403) {
                    msg = 'Incorrect password. Please try again.';
                }
                if (error) error.textContent = msg;
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Request';
                return;
            }
            if (typeof showToast === 'function') {
                showToast(
                    'Data export requested. We will let you know when it is ready.',
                    'success',
                );
            }
            modal.classList.add('hidden');
            await refreshList();
        } catch {
            if (error) error.textContent = 'Failed to submit request';
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Request';
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Request';
        }
    });

    if (refreshBtn) {
        refreshBtn.addEventListener('click', refreshList);
    }

    // Auto-refresh the list when entering the page
    await refreshList();

    // Optional: poll while there's a pending/in-progress export
    setInterval(async () => {
        const hasInProgress = list.querySelector(
            '.data-export-status.pending, .data-export-status.approved, .data-export-status.generating',
        );
        if (hasInProgress) {
            await refreshList();
        }
    }, 15000);
}

function setupLogout() {
    const handleLogout = async (e) => {
        if (e) e.preventDefault();

        if (!confirm('Are you sure you want to log out?')) return;

        try {
            // Clear client-side encryption keys
            if (window.PlexiCrypto) {
                try {
                    await PlexiCrypto.clear();
                } catch (err) {
                    console.warn('Crypto clear failed:', err);
                }
            }

            // Clear IndexedDB cache
            if (typeof clearCache === 'function') {
                try {
                    await clearCache();
                } catch (err) {
                    console.warn('Cache clear failed:', err);
                }
            }

            // Attempt to logout from API server
            try {
                await PlexiAPI.logout();
            } catch (err) {
                console.warn('API logout failed:', err);
            }
        } finally {
            // Small delay to ensure cleanups are processed before redirect
            setTimeout(() => {
                // Use global handler to clear all auth data and redirect
                if (typeof handleAuthFailure === 'function') {
                    handleAuthFailure('User logged out');
                } else {
                    console.warn('handleAuthFailure not found, performing manual redirect');
                    localStorage.removeItem('plexichat-token');
                    window.location.replace('/login?force_logout=1');
                }
            }, 500);
        }
    };

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        // Remove old listeners by cloning (optional but cleaner) or just add new one
        logoutBtn.addEventListener('click', handleLogout);
    }

    const logoutBtnSettings = document.getElementById('logout-btn-settings');
    if (logoutBtnSettings) {
        logoutBtnSettings.addEventListener('click', handleLogout);
    }
}

function setupTheme() {
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyTheme(e.target.value, true);
            showToast('Theme updated', 'success');
        });
    });

    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyAccentColor(e.target.value, true);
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
        // Sync to cloud with debounce
        syncSettingToCloud('font_size', size);
    });

    // Show toast when font size change is complete (on mouseup/touchend)
    fontSizeInput?.addEventListener('change', () => {
        showToast('Font size updated', 'success');
    });

    document.getElementById('compact-mode')?.addEventListener('change', (e) => {
        document.body.classList.toggle('compact-mode', e.target.checked);
        localStorage.setItem('plexichat-compact', e.target.checked);
        // Sync to cloud
        syncSettingToCloud('compact_mode', e.target.checked.toString());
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
        syncSettingToCloud('allow_dms_from_server_members', e.target.checked.toString());
        showToast('DM settings updated', 'success');
    });

    document.getElementById('allow-friend-requests')?.addEventListener('change', (e) => {
        syncSettingToCloud('allow_friend_requests', e.target.checked.toString());
        showToast('Friend request settings updated', 'success');
    });

    document.getElementById('show-activity')?.addEventListener('change', (e) => {
        syncSettingToCloud('show_activity_status', e.target.checked.toString());
        showToast('Activity status settings updated', 'success');
    });

    // New privacy settings
    document.getElementById('read-receipts')?.addEventListener('change', (e) => {
        syncSettingToCloud('read_receipts_enabled', e.target.checked.toString());
        showToast('Read receipts ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('typing-indicators')?.addEventListener('change', (e) => {
        syncSettingToCloud('typing_indicators_enabled', e.target.checked.toString());
        showToast('Typing indicators ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('compact-messages')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-compact-messages-enabled', e.target.checked.toString());
        syncSettingToCloud('compact_messages_enabled', e.target.checked.toString());
        showToast('Message compaction ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
    });

    document.getElementById('show-online-status')?.addEventListener('change', (e) => {
        syncSettingToCloud('show_online_status', e.target.checked.toString());
        showToast('Online status visibility updated', 'success');
    });

    document.getElementById('profile-visibility')?.addEventListener('change', (e) => {
        syncSettingToCloud('profile_visibility', e.target.value);
        showToast('Profile visibility updated', 'success');
    });

    // Appearance settings - timestamps
    document.getElementById('always-show-timestamps')?.addEventListener('change', (e) => {
        document.body.classList.toggle('hide-timestamps', !e.target.checked);
        localStorage.setItem('plexichat-hide-timestamps', (!e.target.checked).toString());
        syncSettingToCloud('always_show_timestamps', e.target.checked.toString());
        showToast('Timestamp visibility updated', 'success');
    });

    // Load timestamp setting
    const hideTimestamps = localStorage.getItem('plexichat-hide-timestamps') === 'true';
    document.body.classList.toggle('hide-timestamps', hideTimestamps);
    const timestampToggle = document.getElementById('always-show-timestamps');
    if (timestampToggle) timestampToggle.checked = !hideTimestamps;

    // Collapsible sidebar setting
    document.getElementById('collapsible-sidebar')?.addEventListener('change', (e) => {
        localStorage.setItem('plexichat-collapsible-sidebar', e.target.checked.toString());
        syncSettingToCloud('collapsible_sidebar', e.target.checked.toString());
        showToast('Sidebar toggle ' + (e.target.checked ? 'enabled' : 'disabled') + '. Refresh to apply.', 'success');
    });

    // Load collapsible sidebar setting
    const collapsibleSidebar = localStorage.getItem('plexichat-collapsible-sidebar') === 'true';
    const sidebarToggle = document.getElementById('collapsible-sidebar');
    if (sidebarToggle) sidebarToggle.checked = collapsibleSidebar;

    // Layout mode setting
    document.querySelectorAll('input[name="layout-mode"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyLayoutMode(e.target.value, true);
            showToast('Layout mode updated', 'success');
        });
    });

    // Load layout mode setting
    const layoutMode = localStorage.getItem('plexichat-layout-mode') || 'next';
    const layoutModeInput = document.querySelector(`input[name="layout-mode"][value="${layoutMode}"]`);
    if (layoutModeInput) layoutModeInput.checked = true;
    applyLayoutMode(layoutMode);
}

// NOTE: applyTheme, applyAccentColor, and applyLayoutMode are defined in ui.js
// They are imported via script tag before this file loads
// Do not redefine them here to avoid duplication and inconsistencies

function setupAvatar() {
    const avatarBtn = document.getElementById('change-avatar-btn');
    const avatarInput = document.getElementById('avatar-input');

    avatarBtn?.addEventListener('click', () => avatarInput?.click());

    avatarInput?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (file.size > 5 * 1024 * 1024) {
            showToast('Avatar must be less than 5MB', 'error');
            return;
        }

        if (!file.type.startsWith('image/')) {
            showToast('Please select an image file', 'error');
            return;
        }

        // Show avatar preview modal instead of direct upload
        showAvatarPreviewModal(file);
    });
}

function showAvatarPreviewModal(file) {
    // Create modal if it doesn't exist
    let modal = document.getElementById('avatar-preview-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'avatar-preview-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Edit Avatar</h2>
                    <button class="close-btn" data-close><i class="ph ph-x"></i></button>
                </div>
                <div class="avatar-editor">
                    <div class="avatar-preview-area">
                        <div class="avatar-crop-container" id="avatar-crop-container">
                            <img id="avatar-preview-img" src="" alt="Preview" draggable="false">
                            <div class="avatar-crop-circle"></div>
                        </div>
                    </div>
                    <div class="avatar-controls">
                        <div class="avatar-zoom-control">
                            <label>Zoom</label>
                            <input type="range" id="avatar-zoom" min="1" max="3" step="0.1" value="1">
                        </div>
                        <div class="avatar-position-controls">
                            <button type="button" class="avatar-position-btn" data-dir="up" title="Move up"><i class="ph ph-arrow-up"></i></button>
                            <button type="button" class="avatar-position-btn" data-dir="left" title="Move left"><i class="ph ph-arrow-left"></i></button>
                            <button type="button" class="avatar-position-btn" data-dir="right" title="Move right"><i class="ph ph-arrow-right"></i></button>
                            <button type="button" class="avatar-position-btn" data-dir="down" title="Move down"><i class="ph ph-arrow-down"></i></button>
                        </div>
                        <p class="avatar-position-hint">
                            Drag the image or use arrows to position
                        </p>
                    </div>
                    <div class="avatar-result-preview">
                        <span>Preview:</span>
                        <div class="avatar-result-circle" id="avatar-result-preview"></div>
                    </div>
                </div>
                <div class="error-message" id="avatar-error"></div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                    <button type="button" class="btn btn-primary" id="upload-avatar-btn">Upload Avatar</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.classList.add('hidden'));
        });
    }

    const img = modal.querySelector('#avatar-preview-img');
    const container = modal.querySelector('#avatar-crop-container');
    const zoomSlider = modal.querySelector('#avatar-zoom');
    const resultPreview = modal.querySelector('#avatar-result-preview');
    const uploadBtn = modal.querySelector('#upload-avatar-btn');
    const error = modal.querySelector('#avatar-error');

    // Position state
    let posX = 50, posY = 50; // percentage
    let scale = 1;
    let isDragging = false;
    let startX, startY;

    function updatePreview() {
        img.style.transform = `scale(${scale})`;
        img.style.transformOrigin = `${posX}% ${posY}%`;
        resultPreview.style.backgroundSize = `${scale * 100}%`;
        resultPreview.style.backgroundPosition = `${posX}% ${posY}%`;
    }

    // Load image
    const reader = new FileReader();
    reader.onload = (e) => {
        img.src = e.target.result;
        resultPreview.style.backgroundImage = `url(${e.target.result})`;
        posX = 50;
        posY = 50;
        scale = 1;
        updatePreview();
    };
    reader.readAsDataURL(file);

    // Reset zoom
    zoomSlider.value = 1;

    // Zoom handler
    zoomSlider.oninput = () => {
        scale = parseFloat(zoomSlider.value);
        updatePreview();
    };

    // Position button handlers
    modal.querySelectorAll('.avatar-position-btn').forEach(btn => {
        btn.onclick = () => {
            const dir = btn.dataset.dir;
            const step = 5;
            switch (dir) {
                case 'up': posY = Math.max(0, posY - step); break;
                case 'down': posY = Math.min(100, posY + step); break;
                case 'left': posX = Math.max(0, posX - step); break;
                case 'right': posX = Math.min(100, posX + step); break;
            }
            updatePreview();
        };
    });

    // Drag handlers
    container.onmousedown = (e) => {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        container.style.cursor = 'grabbing';
    };

    document.onmousemove = (e) => {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        posX = Math.max(0, Math.min(100, posX - dx * 0.5));
        posY = Math.max(0, Math.min(100, posY - dy * 0.5));
        startX = e.clientX;
        startY = e.clientY;
        updatePreview();
    };

    document.onmouseup = () => {
        isDragging = false;
        container.style.cursor = 'move';
    };

    // Touch handlers for mobile
    container.ontouchstart = (e) => {
        isDragging = true;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
    };

    container.ontouchmove = (e) => {
        if (!isDragging) return;
        e.preventDefault();
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        posX = Math.max(0, Math.min(100, posX - dx * 0.5));
        posY = Math.max(0, Math.min(100, posY - dy * 0.5));
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        updatePreview();
    };

    container.ontouchend = () => {
        isDragging = false;
    };

    // Upload handler
    uploadBtn.onclick = async () => {
        uploadBtn.disabled = true;
        uploadBtn.dataset.originalText = 'Upload Avatar';
        uploadBtn.innerHTML = renderSpinner('sm') + ' Uploading...';
        error.textContent = '';

        try {
            const result = await PlexiAPI.uploadAvatar(file);
            if (result.error) {
                error.textContent = result.error.message || 'Failed to upload avatar';
                return;
            }

            // Invalidate cache to ensure we get fresh data with new avatar URL
            PlexiAPI.invalidateCache('/users/@me');

            // Force refresh avatar cache to bust browser caching
            if (typeof refreshAvatarCache === 'function') {
                refreshAvatarCache();
            }

            showToast('Avatar updated!', 'success');
            modal.classList.add('hidden');

            // If the response includes the new avatar_url, update directly
            if (result.avatar_url) {
                currentUser.avatar_url = result.avatar_url;
                // Also update AppState.currentUser if it exists (for app.html)
                if (typeof AppState !== 'undefined' && AppState.currentUser) {
                    AppState.currentUser.avatar_url = result.avatar_url;
                }
                updateAccountDisplay();
                // Update user panel in main app if available
                if (typeof updateUserPanel === 'function') {
                    updateUserPanel();
                }
            } else {
                await loadUser();
            }
        } catch {
            error.textContent = 'Failed to upload avatar. Please try again.';
        } finally {
            uploadBtn.disabled = false;
            uploadBtn.textContent = 'Upload Avatar';
        }
    };

    modal.classList.remove('hidden');
}

function showEditModal(field) {
    const modal = document.getElementById('edit-modal');
    const title = document.getElementById('edit-modal-title');
    const label = document.getElementById('edit-label');
    const input = document.getElementById('edit-input');
    const passwordGroup = document.getElementById('password-confirm-group');
    const error = document.getElementById('edit-error');

    if (!modal || !input) return;

    input.dataset.field = field;
    error.textContent = '';

    switch (field) {
        case 'username':
            title.textContent = 'Change Username';
            label.textContent = 'New Username';
            input.type = 'text';
            input.value = currentUser?.username || '';
            passwordGroup?.classList.add('hidden');
            break;
        case 'email':
            title.textContent = 'Change Email';
            label.textContent = 'New Email';
            input.type = 'email';
            input.value = currentUser?.email || '';
            passwordGroup?.classList.add('hidden');
            break;
        case 'password':
            title.textContent = 'Change Password';
            label.textContent = 'New Password';
            input.type = 'password';
            input.value = '';
            passwordGroup?.classList.remove('hidden');
            break;
        case '2fa-password':
            title.textContent = 'Enable Two-Factor Authentication';
            label.textContent = 'Enter your password to continue';
            input.type = 'password';
            input.value = '';
            passwordGroup?.classList.add('hidden');
            break;
    }

    modal.classList.remove('hidden');
    input.focus();
}

function showPasswordModal() {
    showEditModal('password');
}

async function handleEditSubmit(e) {
    e.preventDefault();

    const input = document.getElementById('edit-input');
    const field = input?.dataset.field;
    const value = input?.value.trim();
    const error = document.getElementById('edit-error');

    if (!value) {
        error.textContent = 'This field is required.';
        return;
    }

    const data = {};

    if (field === '2fa-password') {
        // Handle 2FA password submission
        document.getElementById('edit-modal')?.classList.add('hidden');
        error.textContent = '';
        doEnable2FA(value);
        return;
    }

    if (field === 'password') {
        const currentPassword = document.getElementById('current-password')?.value;
        if (!currentPassword) {
            error.textContent = 'Current password is required.';
            return;
        }
        data.password = value;
        data.current_password = currentPassword;
    } else {
        data[field] = value;
    }

    const result = await PlexiAPI.updateMe(data);

    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 401) errorMsg = 'Invalid current password';
        else if (result.error.code === 409) errorMsg = 'Username or email already taken';
        else if (result.error.code === 400) errorMsg = 'Invalid input';
        error.textContent = errorMsg;
        return;
    }

    document.getElementById('edit-modal')?.classList.add('hidden');
    error.textContent = '';
    await loadUser();
    showToast('Settings updated!', 'success');
}

async function handleStatusSubmit(e) {
    e.preventDefault();

    const customStatus = document.getElementById('custom-status')?.value.trim();
    const customEmoji = document.getElementById('custom-emoji')?.value.trim();
    const status = document.getElementById('presence-status')?.value || 'online';

    // Save as preferred connected status
    localStorage.setItem('plexichat-connected-status', status);

    const result = await PlexiAPI.updatePresence(status, customStatus || null, customEmoji || null);

    if (result.error) {
        showToast('Failed to update status: ' + result.error.message, 'error');
        return;
    }

    // Update WebSocket presence too
    if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
        WebSocketManager.updatePresence(status, customStatus || null, customEmoji || null);
    }

    showToast('Status updated!', 'success');
}

async function handlePresenceSubmit(e) {
    e.preventDefault();

    const status = document.getElementById('presence-status')?.value;
    if (!status) return;

    // Save as preferred connected status - this is what status to show when connected
    localStorage.setItem('plexichat-connected-status', status);

    const result = await PlexiAPI.updatePresence(status);

    if (result.error) {
        showToast('Failed to update presence: ' + result.error.message, 'error');
        return;
    }

    // Update WebSocket presence too
    if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
        WebSocketManager.updatePresence(status);
    }

    showToast('Presence updated! This will be your default status when connected.', 'success');
}

function copyUserId() {
    if (currentUser?.id) {
        navigator.clipboard.writeText(currentUser.id);
        showToast('User ID copied!', 'success');
    }
}

function formatDate(timestamp) {
    if (!timestamp) return 'Unknown';
    // Timestamps from API are in seconds (Unix timestamp), convert to milliseconds
    // If timestamp is less than year 2000 in ms, it's likely in seconds
    let ts = timestamp;
    if (ts < 946684800000) {
        ts = ts * 1000;
    }
    const date = new Date(ts);
    // Check for invalid date (1970 indicates wrong format)
    if (date.getFullYear() < 2000) {
        return 'Unknown';
    }
    return date.toLocaleString();
}

function parseUserAgent(ua) {
    if (!ua) return null;

    // Extract browser and OS from user agent
    let browser = 'Unknown Browser';
    let os = 'Unknown OS';

    // Browser detection (order matters - check more specific first)
    if (ua.includes('Firefox')) browser = 'Firefox';
    else if (ua.includes('Edg/') || ua.includes('Edge/')) browser = 'Edge';
    else if (ua.includes('OPR/') || ua.includes('Opera')) browser = 'Opera';
    else if (ua.includes('Chrome') || ua.includes('CriOS')) browser = 'Chrome';
    else if (ua.includes('Safari')) browser = 'Safari';
    else if (ua.includes('MSIE') || ua.includes('Trident/')) browser = 'Internet Explorer';
    else if (ua.includes('curl')) browser = 'curl';
    else if (ua.includes('python-requests') || ua.includes('Python')) browser = 'Python';
    else if (ua.includes('PostmanRuntime')) browser = 'Postman';

    // OS detection
    if (ua.includes('Windows NT 10') || ua.includes('Windows NT 11')) os = 'Windows';
    else if (ua.includes('Windows')) os = 'Windows';
    else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) os = 'macOS';
    else if (ua.includes('Android')) os = 'Android';
    else if (ua.includes('iPhone') || ua.includes('iPad') || ua.includes('iOS')) os = 'iOS';
    else if (ua.includes('Linux')) os = 'Linux';
    else if (ua.includes('CrOS')) os = 'Chrome OS';

    // If both are unknown, return a truncated version of the UA
    if (browser === 'Unknown Browser' && os === 'Unknown OS') {
        // Return first 30 chars of UA as fallback
        return ua.length > 30 ? ua.substring(0, 30) + '...' : ua;
    }

    return `${browser} on ${os}`;
}

function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

window.revokeSession = revokeSession;
window.copyUserId = copyUserId;


// ==================== Feedback Form ====================

function setupFeedbackForm() {
    const form = document.getElementById('feedback-form');
    const content = document.getElementById('feedback-content');
    const charCount = document.getElementById('feedback-char-count');
    const stars = document.querySelectorAll('#feedback-rating-stars .star');
    const ratingInput = document.getElementById('feedback-rating');

    // Character count
    content?.addEventListener('input', () => {
        if (charCount) charCount.textContent = content.value.length;
    });

    // Star rating
    stars.forEach(star => {
        star.addEventListener('click', () => {
            const rating = parseInt(star.dataset.rating);
            ratingInput.value = rating;
            stars.forEach(s => {
                s.classList.toggle('active', parseInt(s.dataset.rating) <= rating);
            });
        });

        star.addEventListener('mouseenter', () => {
            const rating = parseInt(star.dataset.rating);
            stars.forEach(s => {
                s.classList.toggle('hover', parseInt(s.dataset.rating) <= rating);
            });
        });

        star.addEventListener('mouseleave', () => {
            stars.forEach(s => s.classList.remove('hover'));
        });
    });

    // Form submission
    form?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const submitBtn = document.getElementById('submit-feedback-btn');
        const error = document.getElementById('feedback-error');

        const feedbackContent = content.value.trim();
        const category = document.getElementById('feedback-category').value;
        const rating = ratingInput.value ? parseInt(ratingInput.value) : null;

        if (feedbackContent.length < 10) {
            error.textContent = 'Feedback must be at least 10 characters';
            return;
        }

        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Submit Feedback';
        submitBtn.innerHTML = renderSpinner('sm') + ' Submitting...';
        error.textContent = '';

        try {
            const result = await PlexiAPI.request('POST', '/feedback', {
                content: feedbackContent,
                category: category,
                rating: rating
            });

            if (result.error) {
                error.textContent = result.error.message || 'Failed to submit feedback';
            } else {
                showToast('Thank you for your feedback!', 'success');
                form.reset();
                if (charCount) charCount.textContent = '0';
                stars.forEach(s => s.classList.remove('active'));
                ratingInput.value = '';

                // Update status
                loadFeedbackStatus();
            }
        } catch {
            error.textContent = 'Failed to submit feedback. Please try again.';
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Feedback';
        }
    });

    // Load initial status
    loadFeedbackStatus();
}

async function loadFeedbackStatus() {
    const status = document.getElementById('feedback-status');
    if (!status) return;

    // Ensure API is ready before making request
    if (window.PLEXICHAT_API_READY) {
        try {
            await window.PLEXICHAT_API_READY;
        } catch {
            return;
        }
    }

    if (!PlexiAPI.token) return;

    try {
        const result = await PlexiAPI.request('GET', '/feedback/status');
        if (!result.error) {
            if (!result.enabled) {
                status.innerHTML = '<span class="status-disabled">Feedback submission is currently disabled.</span>';
                document.getElementById('submit-feedback-btn').disabled = true;
            } else if (!result.can_submit) {
                status.innerHTML = `<span class="status-limited">You've reached the feedback limit. Try again later.</span>`;
                document.getElementById('submit-feedback-btn').disabled = true;
            } else {
                status.innerHTML = `<span class="status-ok">Submissions today: ${result.submissions_today}/${result.max_per_day}</span>`;
            }
        }
    } catch (err) {
        console.warn('Failed to load feedback status:', err);
    }
}

// Initialize feedback form when DOM is ready
document.addEventListener('DOMContentLoaded', setupFeedbackForm);


// ==================== Telemetry Settings ====================

function setupTelemetrySettings() {
    const telemetryToggle = document.getElementById('send-telemetry');
    if (!telemetryToggle) return;

    // Check if telemetry is enabled in settings (default to true)
    const storedSetting = localStorage.getItem('plexichat-telemetry-enabled');
    const isEnabled = storedSetting === null ? true : storedSetting === 'true';
    telemetryToggle.checked = isEnabled;

    // Handle toggle change
    telemetryToggle.addEventListener('change', (e) => {
        const enabled = e.target.checked;
        localStorage.setItem('plexichat-telemetry-enabled', enabled ? 'true' : 'false');

        // Update PlexiTelemetry if available
        if (typeof PlexiTelemetry !== 'undefined') {
            PlexiTelemetry.setEnabled(enabled);
        }

        showToast('Telemetry ' + (enabled ? 'enabled' : 'disabled'), 'success');
    });
}

// ==================== Default DM Behavior Settings ====================

function setupDefaultDMSettings() {
    const dmBehaviorSelect = document.getElementById('default-dm-behavior');
    const fixedDmContainer = document.getElementById('fixed-dm-container');
    const fixedDmIdInput = document.getElementById('fixed-dm-id');

    if (!dmBehaviorSelect) return;

    // Load current setting
    const currentBehavior = localStorage.getItem('plexichat-default-dm-behavior') || 'last';
    dmBehaviorSelect.value = currentBehavior;

    if (fixedDmContainer) {
        fixedDmContainer.classList.toggle('hidden', currentBehavior !== 'fixed');
    }

    if (fixedDmIdInput) {
        fixedDmIdInput.value = localStorage.getItem('plexichat-fixed-dm-id') || '';

        fixedDmIdInput.addEventListener('change', (e) => {
            const val = e.target.value.trim();
            localStorage.setItem('plexichat-fixed-dm-id', val);
            syncSettingToCloud('fixed_dm_id', val);
            showToast('Startup conversation ID saved', 'success');
        });
    }

    // Handle change
    dmBehaviorSelect.addEventListener('change', (e) => {
        const behavior = e.target.value;
        localStorage.setItem('plexichat-default-dm-behavior', behavior);
        syncSettingToCloud('default_dm_behavior', behavior);

        if (fixedDmContainer) {
            fixedDmContainer.classList.toggle('hidden', behavior !== 'fixed');
        }

        showToast('Default DM behavior updated', 'success');
    });
}

// Initialize settings when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    setupTelemetrySettings();
    setupDefaultDMSettings();
});


// ==================== Session Settings ====================

function setupSessionSettings() {
    const sessionDuration = document.getElementById('session-duration');
    const extendOnActivity = document.getElementById('extend-session-on-activity');
    const rememberDevice = document.getElementById('remember-device');
    const filterMessageRequests = document.getElementById('filter-message-requests');
    const serverInvitePrivacy = document.getElementById('server-invite-privacy');

    // Load current settings
    if (sessionDuration) {
        const savedDuration = localStorage.getItem('plexichat-session-duration') || '168';
        sessionDuration.value = savedDuration;

        sessionDuration.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-session-duration', e.target.value);
            syncSettingToCloud('session_duration_hours', e.target.value);
            showToast('Session duration updated', 'success');
        });
    }

    if (extendOnActivity) {
        const savedExtend = localStorage.getItem('plexichat-extend-session') !== 'false';
        extendOnActivity.checked = savedExtend;

        extendOnActivity.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-extend-session', e.target.checked.toString());
            syncSettingToCloud('extend_session_on_activity', e.target.checked.toString());
            showToast('Session extension ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (rememberDevice) {
        const savedRemember = localStorage.getItem('plexichat-remember-device') === 'true';
        rememberDevice.checked = savedRemember;

        rememberDevice.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-remember-device', e.target.checked.toString());
            syncSettingToCloud('remember_device', e.target.checked.toString());
            showToast('Device trust ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        });
    }

    // Privacy settings
    if (filterMessageRequests) {
        const savedFilter = localStorage.getItem('plexichat-filter-message-requests') !== 'false';
        filterMessageRequests.checked = savedFilter;

        filterMessageRequests.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-filter-message-requests', e.target.checked.toString());
            syncSettingToCloud('filter_message_requests', e.target.checked.toString());
            showToast('Message request filtering ' + (e.target.checked ? 'enabled' : 'disabled'), 'success');
        });
    }

    if (serverInvitePrivacy) {
        const savedPrivacy = localStorage.getItem('plexichat-server-invite-privacy') || 'everyone';
        serverInvitePrivacy.value = savedPrivacy;

        serverInvitePrivacy.addEventListener('change', (e) => {
            localStorage.setItem('plexichat-server-invite-privacy', e.target.value);
            syncSettingToCloud('server_invite_privacy', e.target.value);
            showToast('Server invite privacy updated', 'success');
        });
    }
}

// Initialize session settings when DOM ready
document.addEventListener('DOMContentLoaded', setupSessionSettings);

// === Passkey (WebAuthn) Management ===

let currentPasskeys = [];

function base64urlToBuffer(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
    const binary = atob(padded);
    const buffer = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        buffer[i] = binary.charCodeAt(i);
    }
    return buffer.buffer;
}

function bufferToBase64url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function loadPasskeys() {
    const passkeyList = document.getElementById('passkey-list');
    const addPasskeyBtn = document.getElementById('add-passkey-btn');
    const passkeyUnsupported = document.getElementById('passkey-unsupported');

    // Check WebAuthn support
    if (!window.PublicKeyCredential) {
        passkeyList.innerHTML = '<p class="text-muted">Passkeys are not supported in this browser.</p>';
        if (passkeyUnsupported) passkeyUnsupported.style.display = 'block';
        return;
    }

    try {
        const passkeys = await PlexiAPI.listPasskeys();
        currentPasskeys = passkeys || [];

        if (currentPasskeys.length === 0) {
            passkeyList.innerHTML = '<p class="text-muted">No passkeys registered yet.</p>';
        } else {
            passkeyList.innerHTML = currentPasskeys.map(pk => `
                <div class="passkey-item" data-id="${pk.id}">
                    <div class="passkey-info">
                        <div class="passkey-icon">
                            <i class="ph ph-lock"></i>
                        </div>
                        <div class="passkey-details">
                            <span class="passkey-name">${settingsEscapeHtml(pk.device_name || 'Unknown Device')}</span>
                            <span class="passkey-meta">${pk.device_type || 'Passkey'} • Added ${new Date(pk.created_at * 1000).toLocaleDateString()}</span>
                        </div>
                    </div>
                    <div class="passkey-actions">
                        <button class="btn btn-small btn-icon rename-passkey-btn" title="Rename" data-id="${pk.id}">
                            <i class="ph ph-pencil-simple"></i>
                        </button>
                        <button class="btn btn-small btn-icon btn-danger revoke-passkey-btn" title="Remove" data-id="${pk.id}">
                            <i class="ph ph-trash"></i>
                        </button>
                    </div>
                </div>
            `).join('');

            // Add event listeners
            document.querySelectorAll('.revoke-passkey-btn').forEach(btn => {
                btn.addEventListener('click', () => revokePasskey(btn.dataset.id));
            });
            document.querySelectorAll('.rename-passkey-btn').forEach(btn => {
                btn.addEventListener('click', () => renamePasskey(btn.dataset.id));
            });
        }

        if (addPasskeyBtn) addPasskeyBtn.style.display = 'inline-flex';
    } catch (err) {
        console.error('Failed to load passkeys:', err);
        passkeyList.innerHTML = '<p class="text-danger">Failed to load passkeys.</p>';
    }
}

function showAddPasskeyModal() {
    const modal = document.getElementById('add-passkey-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.getElementById('passkey-device-name').value = '';
        document.getElementById('add-passkey-error').textContent = '';
        document.getElementById('passkey-device-name').focus();
    }
}

function hideAddPasskeyModal() {
    const modal = document.getElementById('add-passkey-modal');
    if (modal) modal.classList.add('hidden');
}

async function handleAddPasskey(e) {
    e.preventDefault();
    const deviceName = document.getElementById('passkey-device-name').value.trim();
    const errorDiv = document.getElementById('add-passkey-error');
    const submitBtn = e.target.querySelector('button[type="submit"]');

    if (!deviceName) {
        errorDiv.textContent = 'Please enter a device name.';
        return;
    }

    submitBtn.disabled = true;
    submitBtn.dataset.originalText = 'Continue';
    submitBtn.innerHTML = renderSpinner('sm') + ' Registering...';

    try {
        // Step 1: Get registration options from server
        const optionsResult = await PlexiAPI.getPasskeyRegisterOptions(deviceName);

        if (optionsResult.error) {
            throw new Error(optionsResult.error.message || 'Failed to get registration options');
        }

        const { challenge_id, options } = optionsResult;

        // Step 2: Convert options for WebAuthn API
        const regOptions = {
            ...options,
            challenge: base64urlToBuffer(options.challenge),
            user: {
                ...options.user,
                id: base64urlToBuffer(options.user.id)
            },
            excludeCredentials: options.excludeCredentials ? options.excludeCredentials.map(cred => ({
                ...cred,
                id: base64urlToBuffer(cred.id)
            })) : undefined
        };

        // Step 3: Call WebAuthn API
        const credential = await navigator.credentials.create({ publicKey: regOptions });

        // Step 4: Prepare credential for server
        const credentialForServer = {
            id: credential.id,
            rawId: bufferToBase64url(credential.rawId),
            type: credential.type,
            response: {
                clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
                attestationObject: bufferToBase64url(credential.response.attestationObject)
            }
        };

        // Step 5: Complete registration
        const regResult = await PlexiAPI.registerPasskey(challenge_id, credentialForServer);

        if (regResult.error) {
            throw new Error(regResult.error.message || 'Registration failed');
        }

        hideAddPasskeyModal();
        await loadPasskeys();
        showToast('Passkey added successfully!', 'success');

    } catch (err) {
        console.error('Passkey registration error:', err);
        if (err.name === 'NotAllowedError') {
            errorDiv.textContent = 'Registration was cancelled or timed out.';
        } else if (err.name === 'SecurityError') {
            errorDiv.textContent = 'Security error. Ensure you are using HTTPS or localhost.';
        } else {
            errorDiv.textContent = err.message || 'Failed to add passkey';
        }
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Continue';
    }
}

async function revokePasskey(passkeyId) {
    if (!confirm('Are you sure you want to remove this passkey? You will no longer be able to sign in with it.')) {
        return;
    }

    try {
        const result = await PlexiAPI.revokePasskey(passkeyId);
        if (result.error) {
            throw new Error(result.error.message);
        }
        await loadPasskeys();
        showToast('Passkey removed successfully', 'success');
    } catch (err) {
        console.error('Failed to revoke passkey:', err);
        showToast('Failed to remove passkey: ' + err.message, 'error');
    }
}

async function renamePasskey(passkeyId) {
    const passkey = currentPasskeys.find(pk => pk.id == passkeyId);
    if (!passkey) return;

    const newName = prompt('Enter a new name for this passkey:', passkey.device_name);
    if (!newName || newName.trim() === passkey.device_name) return;

    try {
        const result = await PlexiAPI.renamePasskey(passkeyId, newName.trim());
        if (result.error) {
            throw new Error(result.error.message);
        }
        await loadPasskeys();
        showToast('Passkey renamed successfully', 'success');
    } catch (err) {
        console.error('Failed to rename passkey:', err);
        showToast('Failed to rename passkey: ' + err.message, 'error');
    }
}

// Setup passkey management when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    const addPasskeyBtn = document.getElementById('add-passkey-btn');
    const cancelAddPasskeyBtn = document.getElementById('cancel-add-passkey-btn');
    const addPasskeyForm = document.getElementById('add-passkey-form');

    if (addPasskeyBtn) {
        // Show button only if WebAuthn is supported
        if (window.PublicKeyCredential) {
            addPasskeyBtn.style.display = 'inline-flex';
            addPasskeyBtn.addEventListener('click', showAddPasskeyModal);
        }
    }

    if (cancelAddPasskeyBtn) {
        cancelAddPasskeyBtn.addEventListener('click', hideAddPasskeyModal);
    }

    if (addPasskeyForm) {
        addPasskeyForm.addEventListener('submit', handleAddPasskey);
    }

    // Load passkeys when security section is shown
    const securityLink = document.querySelector('a[href="#security"]');
    if (securityLink) {
        securityLink.addEventListener('click', () => {
            setTimeout(loadPasskeys, 100);
        });
    }

    // Load passkeys on initial load if security is active
    if (window.location.hash === '#security') {
        loadPasskeys();
    }
});

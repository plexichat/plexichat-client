import { showAvatarPreviewModal } from '../../settings/profile/index.js';
import { readStorage, writeStorage, removeStorage } from '../../storage.js';
import { formatSettingsDate } from '../../settings/date-format-cache.js';
import { flagFieldError, clearFieldError } from '../../app/form-field-errors.js';
/**
 * Settings UI Module
 * Base settings modal tabs, event navigation, and form handlers.
 * Extracted from settings.js
 */

let sections = null;
var navLinks = null;

async function init() {
    // Load system capabilities early
    if (typeof loadServerCapabilities === 'function') {
        window.loadServerCapabilities();
    }

    // Setup navigation FIRST
    try {
        setupNavigation();
    } catch (e) {
        console.error('Error setting up navigation:', e);
    }

    // Setup forms and other UI handlers
    try {
        setupForms();
        setupDeleteAccount();
        setupDataExport();
        setupLogout();
        if (typeof setupTheme === 'function') setupTheme();
        setupAvatar();
    } catch (e) {
        console.error('Error setting up UI handlers:', e);
    }

    try {
        if (typeof loadSavedTheme === 'function') window.loadSavedTheme();
    } catch (e) {
        console.error('Error loading theme:', e);
    }

    // Wait for PlexiAPI to be initialized
    if (window.PLEXICHAT_API_READY) {
        try {
            await window.PLEXICHAT_API_READY;
        } catch (e) {
            console.error('API init failed:', e);
        }
    }

    // Load user data
    try {
        if (typeof loadUser === 'function') await loadUser();
    } catch (e) {
        console.error('Error loading user:', e);
    }

    // Initialize presence status dropdown
    try {
        const savedStatus = readStorage('plexichat-connected-status') || 'online';
        const presenceSelect = document.getElementById('presence-status');
        if (presenceSelect) presenceSelect.value = savedStatus;
    } catch (e) {
        console.error('Error loading presence preference:', e);
    }

    // Load cloud settings
    try {
        if (typeof loadCloudSettingsForSettingsPage === 'function') {
            await loadCloudSettingsForSettingsPage();
        }
    } catch (e) {
        console.error('Error loading cloud settings:', e);
    }

    try {
        if (typeof load2FAStatus === 'function') await load2FAStatus();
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
        if (typeof loadSessions === 'function') await loadSessions();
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

function setupNavigation() {
    sections = document.querySelectorAll('.settings-section');
    navLinks = document.querySelectorAll('.settings-nav a[data-section]');

    if (navLinks.length === 0) return;

    navLinks.forEach((link) => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const section = link.dataset.section;

            navLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');

            sections.forEach(s => s.classList.remove('active'));
            const targetSection = document.getElementById(`${section}-section`);
            if (targetSection) {
                targetSection.classList.add('active');
            }
        });
    });
}

function setupForms() {
    document.querySelectorAll('[data-edit]').forEach(btn => {
        btn.addEventListener('click', () => {
            const field = btn.dataset.edit;
            if (typeof showEditModal === 'function') showEditModal(field);
        });
    });

    document.getElementById('edit-form')?.addEventListener('submit', (e) => {
        if (typeof handleEditSubmit === 'function') handleEditSubmit(e);
    });
    document.getElementById('status-form')?.addEventListener('submit', (e) => {
        if (typeof handleStatusSubmit === 'function') handleStatusSubmit(e);
    });
    document.getElementById('status-emoji-btn')?.addEventListener('click', (e) => {
        const rect = e.target.getBoundingClientRect();
        if (typeof window.EmojiPicker !== 'undefined') {
            window.EmojiPicker.show(rect.left, rect.top, (emoji) => {
                const input = document.getElementById('custom-emoji');
                if (input) input.value = emoji;
            });
        }
    });
    document.getElementById('presence-form')?.addEventListener('submit', (e) => {
        if (typeof handlePresenceSubmit === 'function') handlePresenceSubmit(e);
    });
    document.getElementById('change-password-btn')?.addEventListener('click', () => {
        if (typeof showPasswordModal === 'function') showPasswordModal(); // pragma: allowlist secret
    });
    document.getElementById('copy-user-id-btn')?.addEventListener('click', () => {
        if (typeof copyUserId === 'function') copyUserId();
    });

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
        form.reset();
        if (error) error.textContent = '';
        clearFieldError('delete-password', 'delete-account-error');
        // A generic rejection flags both credential fields; reopening must
        // not leave the 2FA code stale-flagged against the cleared alert.
        clearFieldError('delete-2fa-code', 'delete-account-error');
        if (twofaGroup) {
            const user = window.currentUser || window.AppState?.currentUser || null;
            twofaGroup.style.display = user?.totp_enabled ? 'block' : 'none';
        }
        modal.classList.remove('hidden');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const password = document.getElementById('delete-password').value;
        const code = document.getElementById('delete-2fa-code').value.trim();
        const submitBtn = form.querySelector('button[type="submit"]');

        submitBtn.disabled = true;
        // A disabled control alone is silent to assistive tech; mark the
        // button busy for the in-flight deletion and clear it on hand-back.
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.textContent = 'Scheduling Deletion...';
        if (error) error.textContent = '';
        // A retry must not keep either credential flagged invalid or
        // described by a stale error from the previous failed attempt.
        clearFieldError('delete-password', 'delete-account-error');
        clearFieldError('delete-2fa-code', 'delete-account-error');

        try {
            const result = await PlexiAPI.deleteAccount(password, code || null);
            if (result.error) {
                const serverMessage = String(result.error.message || '');
                const namesBoth = /password or (?:2fa )?code/i.test(serverMessage);
                const namesPassword = /incorrect password|invalid password/i.test(serverMessage);
                const namesCode = /invalid (?:2fa )?code|2fa code required/i.test(serverMessage);
                // A credential rejection must flag the field it actually
                // names (WCAG 3.3.1), like the disable-2FA gate: its 401s are
                // distinguishable ("Invalid password" vs "Invalid 2FA code"),
                // while this route collapses both into one generic
                // "Invalid password or 2FA code" (400 from the current
                // server, 401 from older ones). Flagging the password for
                // every rejection -- including a code-only 401, a 429 or a
                // 500 whose credentials may be correct -- sent the user to
                // fix the wrong field. The sibling delete form
                // (settings/account/delete.js) uses the same contract: a
                // generic rejection flags both fields and focuses the
                // first; non-credential failures stay banner-only.
                const isCredentialRejection = result.error.code === 401
                    || (result.error.code === 400 && (namesBoth || namesPassword || namesCode));
                if (isCredentialRejection) {
                    if (namesPassword && !namesCode && !namesBoth) {
                        const errorMsg = 'Invalid password';
                        flagFieldError('delete-password', 'delete-account-error', errorMsg);
                    } else if (namesCode && !namesPassword && !namesBoth) {
                        flagFieldError('delete-2fa-code', 'delete-account-error', 'Invalid 2FA code');
                    } else {
                        const errorMsg = 'Invalid password or 2FA code';
                        flagFieldError('delete-2fa-code', 'delete-account-error', errorMsg);
                        flagFieldError('delete-password', 'delete-account-error', errorMsg);
                    }
                } else {
                    const bannerMsg = result.error.code === 400
                        ? 'Validation failed: ' + result.error.message
                        : result.error.message;
                    if (error) error.textContent = bannerMsg;
                }
                submitBtn.disabled = false;
                submitBtn.removeAttribute('aria-busy');
                submitBtn.textContent = 'Confirm Deletion';
            } else {
                window.showToast('Account scheduled for deletion. Logging out...', 'success');
                modal.classList.add('hidden');
                setTimeout(() => {
                    removeStorage('plexichat-token');
                    window.location.replace('/login?deleted=1');
                }, 2000);
            }
        } catch {
            // A network failure never reached credential validation, so the
            // password may be correct: stay banner-only like the
            // settings/account/delete.js copy instead of flagging (and
            // focusing) #delete-password for a transport failure.
            if (error) error.textContent = 'Failed to schedule deletion. Please try again.';
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            submitBtn.textContent = 'Confirm Deletion';
        }
    });
}

function setupLogout() {
    const handleLogout = async (e) => {
        if (e) e.preventDefault();
        if (!confirm('Are you sure you want to log out?')) return;

        try {
            if (window.PlexiCrypto) {
                try { await PlexiCrypto.clear(); } catch (err) { console.warn('Crypto clear failed:', err); }
            }
            if (typeof clearCache === 'function') {
                try { await clearCache(); } catch (err) { console.warn('Cache clear failed:', err); }
            }
            try { await PlexiAPI.logout(); } catch (err) { console.warn('API logout failed:', err); }
        } finally {
            setTimeout(() => {
                if (typeof handleAuthFailure === 'function') {
                    handleAuthFailure('User logged out');
                } else {
                    removeStorage('plexichat-token');
                    window.location.replace('/login?force_logout=1');
                }
            }, 500);
        }
    };

    document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
    document.getElementById('logout-btn-settings')?.addEventListener('click', handleLogout);
}

function setupAvatar() {
    const avatarBtn = document.getElementById('change-avatar-btn');
    const avatarInput = document.getElementById('avatar-input');
    avatarBtn?.addEventListener('click', () => avatarInput?.click());
    avatarInput?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        // A fresh pick clears any stale invalid state left by a rejected file.
        clearFieldError('avatar-input', 'avatar-input-error');
        // An upload rejection in the preview modal leaves the same picker
        // linked to #avatar-error; a new file must clear that state too
        // before the reused modal reopens (settings/profile/index.js does).
        clearFieldError('avatar-input', 'avatar-error');
        if (file.size > 5 * 1024 * 1024) {
            const message = 'Avatar must be less than 5MB';
            flagFieldError('avatar-input', 'avatar-input-error', message);
            // The picker input is visually hidden: focus the visible button
            // that proxies it so keyboard users land on the failing field.
            avatarBtn?.focus();
            window.showToast(message, 'error');
            return;
        }
        if (!file.type.startsWith('image/')) {
            const message = 'Please select an image file';
            flagFieldError('avatar-input', 'avatar-input-error', message);
            avatarBtn?.focus();
            window.showToast(message, 'error');
            return;
        }
        // Delegates to the original settings.js implementation
        showAvatarPreviewModal(file);
    });
}

function loadServerConfig() {
    const serverAddressInput = document.getElementById('server-address');
    if (!serverAddressInput) return;
    const cfg = window.PLEXICHAT_CONFIG || {};
    const configuredUrl = (cfg.serverUrl || '').trim();
    const hideField = cfg.hideServerField === true;
    const savedAddress = readStorage('plexichat-server-address');
    const currentApiUrl = window.PLEXICHAT_API_URL || 'http://localhost:8000';

    serverAddressInput.placeholder = currentApiUrl.replace('/api/v1', '');
    serverAddressInput.value = configuredUrl || savedAddress || '';

    if (configuredUrl) {
        writeStorage('plexichat_server_url', configuredUrl);
    }
    if (hideField) {
        serverAddressInput.disabled = true;
        const form = document.getElementById('server-config-form');
        const submitBtn = form?.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.style.display = 'none';
    }
}

async function checkConnection() {
    const indicator = document.getElementById('connection-indicator');
    const statusText = document.getElementById('connection-status-text');
    const serverInput = document.getElementById('server-address');
    if (!indicator || !statusText) return;

    indicator.className = 'status-indicator checking';
    statusText.textContent = 'Checking...';

    let testUrl = null;
    if (serverInput && serverInput.value.trim()) {
        let addr = serverInput.value.trim();
        if (!addr.startsWith('http://') && !addr.startsWith('https://')) addr = 'https://' + addr;
        addr = addr.replace(/\/+$/, '');
        testUrl = addr + '/api/v1/health';
    }

    try {
        let result;
        if (testUrl) {
            const response = await fetch(testUrl, { method: 'GET', mode: 'cors', signal: AbortSignal.timeout(10000) });
            if (response.ok) result = await response.json();
            else result = { error: { message: `HTTP ${response.status}` } };
        } else {
            result = await PlexiAPI.getHealth();
        }

        if (result.error) {
            indicator.className = 'status-indicator offline';
            statusText.textContent = 'Disconnected - ' + (result.error.message || 'Connection failed');
        } else {
            indicator.className = 'status-indicator online';
            let versionStr = 'unknown';
            if (testUrl) {
                try {
                    const versionUrl = testUrl.replace('/health', '/version');
                    const r = await fetch(versionUrl, { mode: 'cors', signal: AbortSignal.timeout(5000) });
                    if (r.ok) { const d = await r.json(); versionStr = d.version?.string || d.version || 'unknown'; }
                } catch {}
            } else {
                const vr = await PlexiAPI.getVersion();
                versionStr = vr.version?.string || vr.version || 'unknown';
            }
            statusText.textContent = `Connected - Server version: ${versionStr}`;
        }
    } catch (e) {
        indicator.className = 'status-indicator offline';
        statusText.textContent = 'Disconnected - ' + (e.message || 'Connection failed');
    }
}

// Data Export support
const DATA_EXPORT_STATUS_LABELS = {
    pending: 'Pending', approved: 'Approved', generating: 'Generating',
    ready: 'Ready', downloaded: 'Downloaded', failed: 'Failed',
    cancelled: 'Cancelled', denied: 'Denied', expired: 'Expired',
};

function dataExportFormatBytes(bytes) {
    if (bytes == null || isNaN(bytes)) return '\u2014';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function dataExportFormatDate(unixSeconds) {
    if (!unixSeconds) return '\u2014';
    try { return formatSettingsDate(new Date(unixSeconds * 1000)); } catch { return '\u2014'; }
}

function dataExportSaveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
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
        list.innerHTML = '<div class="data-export-hint">Loading…</div>';
        try {
            const result = await PlexiAPI.getDataExports();
            if (result?.error) {
                list.innerHTML = '';
                if (hint) hint.textContent = result.error.message || 'Failed to load exports.';
                return;
            }
            const requests = Array.isArray(result?.requests) ? result.requests : [];
            renderExports(requests);
            updateRateLimitHint(requests);
        } catch (err) {
            list.innerHTML = '<div class="data-export-hint">Failed to load exports.</div>';
            console.error('Failed to refresh data exports:', err);
        }
    }

    function updateRateLimitHint(requests) {
        if (!hint) return;
        const nowSec = Math.floor(Date.now() / 1000);
        const oneDayAgo = nowSec - 86400;
        const recent = requests.find(
            r => r.requested_at && r.requested_at >= oneDayAgo &&
                ['pending', 'approved', 'generating', 'ready', 'downloaded'].includes(r.status)
        );
        if (recent) {
            const remaining = recent.requested_at + 86400 - nowSec;
            const hours = Math.floor(remaining / 3600);
            const minutes = Math.floor((remaining % 3600) / 60);
            hint.textContent = `You can request another export in ~${hours}h ${minutes}m (rate limit: 1 per 24 hours).`;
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
            dl.addEventListener('click', async () => {
                try {
                    window.showToast('Preparing download…', 'info');
                    const result = await PlexiAPI.downloadDataExport(req.id);
                    if (result?.error) { window.showToast(result.error.message || 'Download failed', 'error'); return; }
                    const filename = result.filename || `dsar_export_${req.id}.${req.format || 'json'}`;
                    dataExportSaveBlob(result.blob, filename);
                    window.showToast('Download started', 'success');
                    await refreshList();
                } catch { window.showToast('Download failed', 'error'); }
            });
            actions.appendChild(dl);
        }

        if (['pending', 'approved', 'generating'].includes(statusKey)) {
            const cancel = document.createElement('button');
            cancel.className = 'btn btn-secondary btn-small';
            cancel.textContent = 'Cancel';
            cancel.addEventListener('click', async () => {
                if (!confirm(`Cancel export request #${req.id}?`)) return;
                try {
                    const result = await PlexiAPI.cancelDataExport(req.id);
                    if (result?.error) { window.showToast(result.error.message || 'Failed to cancel', 'error'); return; }
                    window.showToast('Export cancelled', 'success');
                    await refreshList();
                } catch { window.showToast('Cancel failed', 'error'); }
            });
            actions.appendChild(cancel);
        }

        item.appendChild(actions);
        return item;
    }

    requestBtn.addEventListener('click', () => {
        form.reset();
        if (error) error.textContent = '';
        clearFieldError('data-export-password', 'data-export-error');
        modal.classList.remove('hidden');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const password = document.getElementById('data-export-password').value;
        const format = document.getElementById('data-export-format').value || 'json';
        const submitBtn = form.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting…';
        // A disabled control with a busy label is still silent to assistive
        // tech. Mirror the sibling submit handlers: mark the in-flight button
        // and its dialog region busy, then settle both on every completion path.
        submitBtn.setAttribute('aria-busy', 'true');
        modal?.setAttribute?.('aria-busy', 'true');
        if (error) error.textContent = '';
        clearFieldError('data-export-password', 'data-export-error');

        try {
            const result = await PlexiAPI.requestDataExport(password, format);
            if (result?.error) {
                let msg = result.error.message || 'Failed to submit request';
                if (result.error.code === 429) msg = 'You can only request one export every 24 hours. Please try again later.';
                else if (result.error.code === 403) msg = 'Incorrect password. Please try again.';
                // Only a 403 names the password field. A 429 (rate limit),
                // 400 or 500 may follow a correct password, so flagging
                // #data-export-password for every rejection sent the user
                // to fix the wrong field (WCAG 3.3.1) -- the
                // settings/account/data-export.js copy already stays
                // banner-only for those; mirror it here.
                if (result.error.code === 403) {
                    flagFieldError('data-export-password', 'data-export-error', msg);
                } else if (error) {
                    error.textContent = msg;
                }
                submitBtn.disabled = false;
                submitBtn.removeAttribute('aria-busy');
                modal?.removeAttribute?.('aria-busy');
                submitBtn.textContent = 'Submit Request';
                return;
            }
            window.showToast('Data export requested. We will let you know when it is ready.', 'success');
            modal.classList.add('hidden');
            await refreshList();
        } catch {
            // A transport failure says nothing about the password: stay
            // banner-only like the settings/account/data-export.js copy.
            if (error) error.textContent = 'Failed to submit request';
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            modal?.removeAttribute?.('aria-busy');
            submitBtn.textContent = 'Submit Request';
        } finally {
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            modal?.removeAttribute?.('aria-busy');
            submitBtn.textContent = 'Submit Request';
        }
    });

    if (refreshBtn) refreshBtn.addEventListener('click', refreshList);
    await refreshList();

    setInterval(async () => {
        const hasInProgress = list.querySelector(
            '.data-export-status.pending, .data-export-status.approved, .data-export-status.generating'
        );
        if (hasInProgress) await refreshList();
    }, 15000);
}

// Toast helper for settings page
function showToastLocal(message, type = 'info') {
    if (typeof showToast === 'function') { window.showToast(message, type); return; }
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
    setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 300); }, 3000);
}

// Attach to window for backward compatibility
window.init = init;
window.setupNavigation = setupNavigation;
window.setupForms = setupForms;
window.setupDeleteAccount = setupDeleteAccount;
window.setupLogout = setupLogout;
window.setupAvatar = setupAvatar;
window.loadServerConfig = loadServerConfig;
window.checkConnection = checkConnection;
window.setupDataExport = setupDataExport;
window.showToastLocal = showToastLocal;
window.sections = sections;
window.navLinks = navLinks;

// ES module exports
export { init, setupNavigation, setupForms, setupDeleteAccount,
    setupLogout, setupAvatar, loadServerConfig, checkConnection,
    setupDataExport, showToastLocal, sections, navLinks,
    dataExportFormatBytes, dataExportFormatDate, dataExportSaveBlob, DATA_EXPORT_STATUS_LABELS };

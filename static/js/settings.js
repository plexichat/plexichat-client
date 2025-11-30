/**
 * PlexiChat Web Client - Settings Page
 */

// State
let currentUser = null;
let twoFASecret = null;

// DOM Elements
const sections = document.querySelectorAll('.settings-section');
const navLinks = document.querySelectorAll('.settings-nav a[data-section]');

// Initialize
document.addEventListener('DOMContentLoaded', init);

async function init() {
    await loadUser();
    await load2FAStatus();
    await loadSessions();
    loadServerConfig();
    loadSavedSettings();
    setupNavigation();
    setupForms();
    setupLogout();
    setupTheme();
    setupAvatar();
    checkConnection();
}

// Load user data
async function loadUser() {
    const result = await PlexiAPI.getMe();
    if (result.error) {
        window.location.href = '/login';
        return;
    }
    currentUser = result;
    updateAccountDisplay();
}

// Update account display
function updateAccountDisplay() {
    if (!currentUser) return;
    
    document.getElementById('account-username').textContent = currentUser.username;
    document.getElementById('account-email').textContent = currentUser.email;
    document.getElementById('account-id').textContent = currentUser.id;
    
    const avatar = document.getElementById('account-avatar');
    if (currentUser.avatar_url) {
        avatar.style.backgroundImage = `url(${currentUser.avatar_url})`;
        avatar.style.backgroundSize = 'cover';
    } else {
        avatar.style.background = getAvatarColor(currentUser.id);
    }
}

// Load 2FA status
async function load2FAStatus() {
    const result = await PlexiAPI.get2FAStatus();
    const status2fa = document.getElementById('2fa-status');
    const actions = document.getElementById('2fa-actions');
    const setupBtn = document.getElementById('setup-2fa-btn');
    
    if (result.error) {
        status2fa.textContent = 'Unable to load 2FA status.';
        return;
    }
    
    if (result.enabled || currentUser?.totp_enabled) {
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

// Start 2FA enable process
async function startEnable2FA() {
    const password = prompt('Enter your password to enable 2FA:');
    if (!password) return;
    
    const result = await PlexiAPI.enable2FA(password);
    
    if (result.error) {
        showToast(result.error.message, 'error');
        return;
    }
    
    // Show QR code and setup form
    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-setup-container').classList.remove('hidden');
    
    if (result.qr_code) {
        document.getElementById('2fa-qr-code').src = result.qr_code;
    } else if (result.provisioning_uri) {
        // Generate QR code from URI using a simple approach
        document.getElementById('2fa-qr-code').src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(result.provisioning_uri)}`;
    }
    
    if (result.secret) {
        document.getElementById('2fa-secret').textContent = result.secret;
        twoFASecret = result.secret;
    }
    
    if (result.backup_codes && result.backup_codes.length > 0) {
        const backupSection = document.getElementById('backup-codes-section');
        const backupList = document.getElementById('backup-codes-list');
        backupSection.classList.remove('hidden');
        backupList.innerHTML = result.backup_codes.map(code => `<code>${code}</code>`).join('');
    }
}

// Confirm 2FA setup
document.getElementById('confirm-2fa-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('2fa-confirm-code').value;
    const error = document.getElementById('2fa-error');
    
    const result = await PlexiAPI.confirm2FA(code);
    
    if (result.error) {
        error.textContent = result.error.message;
        return;
    }
    
    showToast('Two-factor authentication enabled!', 'success');
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    await load2FAStatus();
});

// Cancel 2FA setup
document.getElementById('cancel-2fa-btn')?.addEventListener('click', () => {
    document.getElementById('2fa-setup-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('2fa-confirm-code').value = '';
    document.getElementById('2fa-error').textContent = '';
});

// Show disable 2FA form
function showDisable2FA() {
    document.getElementById('2fa-actions').classList.add('hidden');
    document.getElementById('2fa-disable-container').classList.remove('hidden');
}

// Disable 2FA
document.getElementById('disable-2fa-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('disable-2fa-password').value;
    const code = document.getElementById('disable-2fa-code').value;
    const error = document.getElementById('disable-2fa-error');
    
    const result = await PlexiAPI.disable2FA(password, code);
    
    if (result.error) {
        error.textContent = result.error.message;
        return;
    }
    
    showToast('Two-factor authentication disabled.', 'success');
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
    document.getElementById('disable-2fa-password').value = '';
    document.getElementById('disable-2fa-code').value = '';
    await load2FAStatus();
});

// Cancel disable 2FA
document.getElementById('cancel-disable-2fa-btn')?.addEventListener('click', () => {
    document.getElementById('2fa-disable-container').classList.add('hidden');
    document.getElementById('2fa-actions').classList.remove('hidden');
});

// Load sessions
async function loadSessions() {
    const result = await PlexiAPI.getSessions();
    const container = document.getElementById('sessions-list');
    
    if (result.error) {
        container.innerHTML = '<p>Unable to load sessions.</p>';
        return;
    }
    
    if (!Array.isArray(result) || result.length === 0) {
        container.innerHTML = '<p>No active sessions found.</p>';
        return;
    }
    
    container.innerHTML = result.map(session => `
        <div class="session-item" data-session-id="${session.id}">
            <div class="session-info">
                <div class="session-device">${session.device_id || 'Unknown Device'}</div>
                <div class="session-details">
                    <span>IP: ${session.ip_address || 'Unknown'}</span>
                    <span>Last active: ${formatDate(session.last_activity)}</span>
                </div>
            </div>
            <button class="btn btn-small btn-danger" onclick="revokeSession('${session.id}')">Revoke</button>
        </div>
    `).join('');
}

// Revoke session
async function revokeSession(sessionId) {
    if (!confirm('Revoke this session?')) return;
    
    const result = await PlexiAPI.revokeSession(sessionId);
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        showToast('Session revoked.', 'success');
        await loadSessions();
    }
}

// Revoke all sessions
document.getElementById('revoke-all-sessions-btn')?.addEventListener('click', async () => {
    if (!confirm('Revoke all other sessions? You will remain logged in on this device.')) return;
    
    const result = await PlexiAPI.request('POST', '/auth/sessions/revoke-all', { except_current: true });
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        showToast('All other sessions revoked.', 'success');
        await loadSessions();
    }
});

// Load server config
async function loadServerConfig() {
    const result = await PlexiAPI.request('GET', '/config/server');
    if (result.server_address) {
        document.getElementById('server-address').value = result.server_address;
    }
}

// Save server config
document.getElementById('server-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const address = document.getElementById('server-address').value.trim();
    
    const result = await PlexiAPI.request('POST', '/config/server', { server_address: address });
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        showToast('Server address saved. Reconnecting...', 'success');
        setTimeout(() => window.location.reload(), 1000);
    }
});

// Check connection
async function checkConnection() {
    const indicator = document.getElementById('connection-indicator');
    const statusText = document.getElementById('connection-status-text');
    
    indicator.className = 'status-indicator checking';
    statusText.textContent = 'Checking...';
    
    const result = await PlexiAPI.getHealth();
    
    if (result.error) {
        indicator.className = 'status-indicator offline';
        statusText.textContent = 'Disconnected - ' + result.error.message;
    } else {
        indicator.className = 'status-indicator online';
        statusText.textContent = `Connected - Server v${result.version || 'unknown'}`;
    }
}

document.getElementById('check-connection-btn')?.addEventListener('click', checkConnection);

// Setup navigation
function setupNavigation() {
    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const section = link.dataset.section;
            
            navLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');
            
            sections.forEach(s => s.classList.remove('active'));
            document.getElementById(`${section}-section`).classList.add('active');
        });
    });
}

// Setup forms
function setupForms() {
    // Edit buttons
    document.querySelectorAll('[data-edit]').forEach(btn => {
        btn.addEventListener('click', () => {
            const field = btn.dataset.edit;
            showEditModal(field);
        });
    });
    
    // Edit form
    document.getElementById('edit-form').addEventListener('submit', handleEditSubmit);
    
    // Status form
    document.getElementById('status-form').addEventListener('submit', handleStatusSubmit);
    
    // Presence form
    document.getElementById('presence-form').addEventListener('submit', handlePresenceSubmit);
    
    // Change password button
    document.getElementById('change-password-btn').addEventListener('click', showPasswordModal);
    
    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            btn.closest('.modal').classList.add('hidden');
        });
    });
}

// Setup logout
function setupLogout() {
    document.getElementById('logout-btn').addEventListener('click', async (e) => {
        e.preventDefault();
        if (!confirm('Are you sure you want to log out?')) return;
        
        await PlexiAPI.logout();
        window.location.href = '/login';
    });
}

// Setup theme
function setupTheme() {
    // Theme selection
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyTheme(e.target.value);
            localStorage.setItem('plexichat-theme', e.target.value);
        });
    });
    
    // Accent color selection
    document.querySelectorAll('input[name="accent"]').forEach(input => {
        input.addEventListener('change', (e) => {
            applyAccentColor(e.target.value);
            localStorage.setItem('plexichat-accent', e.target.value);
        });
    });
    
    // Font size
    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    fontSizeInput?.addEventListener('input', (e) => {
        const size = e.target.value;
        fontSizeValue.textContent = size + 'px';
        document.documentElement.style.setProperty('--font-size-base', size + 'px');
        localStorage.setItem('plexichat-font-size', size);
    });
    
    // Compact mode
    document.getElementById('compact-mode')?.addEventListener('change', (e) => {
        document.body.classList.toggle('compact-mode', e.target.checked);
        localStorage.setItem('plexichat-compact', e.target.checked);
    });
}

// Apply theme
function applyTheme(theme) {
    const themes = {
        dark: {
            '--bg-primary': '#1a1a2e',
            '--bg-secondary': '#16213e',
            '--bg-tertiary': '#0f3460',
            '--bg-hover': '#1f4068',
            '--text-primary': '#eaeaea',
            '--text-secondary': '#a0a0a0',
            '--text-muted': '#6a6a6a',
            '--border': '#2a2a4a'
        },
        light: {
            '--bg-primary': '#ffffff',
            '--bg-secondary': '#f5f5f5',
            '--bg-tertiary': '#e8e8e8',
            '--bg-hover': '#d0d0d0',
            '--text-primary': '#1a1a1a',
            '--text-secondary': '#4a4a4a',
            '--text-muted': '#8a8a8a',
            '--border': '#d0d0d0'
        },
        midnight: {
            '--bg-primary': '#0d0d0d',
            '--bg-secondary': '#1a1a1a',
            '--bg-tertiary': '#262626',
            '--bg-hover': '#333333',
            '--text-primary': '#ffffff',
            '--text-secondary': '#b0b0b0',
            '--text-muted': '#707070',
            '--border': '#404040'
        },
        forest: {
            '--bg-primary': '#1a2e1a',
            '--bg-secondary': '#162116',
            '--bg-tertiary': '#0f3d0f',
            '--bg-hover': '#1f4d1f',
            '--text-primary': '#e8f5e8',
            '--text-secondary': '#a0c0a0',
            '--text-muted': '#6a8a6a',
            '--border': '#2a4a2a'
        }
    };
    
    const themeVars = themes[theme] || themes.dark;
    Object.entries(themeVars).forEach(([key, value]) => {
        document.documentElement.style.setProperty(key, value);
    });
}

// Apply accent color
function applyAccentColor(color) {
    document.documentElement.style.setProperty('--accent', color);
    // Calculate hover color (slightly lighter)
    const hoverColor = adjustColor(color, 20);
    document.documentElement.style.setProperty('--accent-hover', hoverColor);
}

function adjustColor(color, amount) {
    const hex = color.replace('#', '');
    const r = Math.min(255, parseInt(hex.substr(0, 2), 16) + amount);
    const g = Math.min(255, parseInt(hex.substr(2, 2), 16) + amount);
    const b = Math.min(255, parseInt(hex.substr(4, 2), 16) + amount);
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

// Load saved settings
function loadSavedSettings() {
    const theme = localStorage.getItem('plexichat-theme') || 'dark';
    const accent = localStorage.getItem('plexichat-accent') || '#e94560';
    const fontSize = localStorage.getItem('plexichat-font-size') || '14';
    const compact = localStorage.getItem('plexichat-compact') === 'true';
    
    // Apply saved theme
    applyTheme(theme);
    const themeInput = document.querySelector(`input[name="theme"][value="${theme}"]`);
    if (themeInput) themeInput.checked = true;
    
    // Apply saved accent
    applyAccentColor(accent);
    const accentInput = document.querySelector(`input[name="accent"][value="${accent}"]`);
    if (accentInput) accentInput.checked = true;
    
    // Apply saved font size
    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    if (fontSizeInput) {
        fontSizeInput.value = fontSize;
        fontSizeValue.textContent = fontSize + 'px';
        document.documentElement.style.setProperty('--font-size-base', fontSize + 'px');
    }
    
    // Apply compact mode
    if (compact) {
        document.body.classList.add('compact-mode');
        const compactInput = document.getElementById('compact-mode');
        if (compactInput) compactInput.checked = true;
    }
}

// Setup avatar upload
function setupAvatar() {
    const avatarBtn = document.getElementById('change-avatar-btn');
    const avatarInput = document.getElementById('avatar-input');
    
    avatarBtn?.addEventListener('click', () => avatarInput.click());
    
    avatarInput?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        if (file.size > 5 * 1024 * 1024) {
            showToast('Avatar must be less than 5MB', 'error');
            return;
        }
        
        const result = await PlexiAPI.uploadAvatar(file);
        if (result.error) {
            showToast(result.error.message, 'error');
        } else {
            showToast('Avatar updated!', 'success');
            await loadUser();
        }
    });
}

// Show edit modal
function showEditModal(field) {
    const modal = document.getElementById('edit-modal');
    const title = document.getElementById('edit-modal-title');
    const label = document.getElementById('edit-label');
    const input = document.getElementById('edit-input');
    const passwordGroup = document.getElementById('password-confirm-group');
    
    input.dataset.field = field;
    
    switch (field) {
        case 'username':
            title.textContent = 'Change Username';
            label.textContent = 'New Username';
            input.type = 'text';
            input.value = currentUser.username;
            passwordGroup.classList.add('hidden');
            break;
        case 'email':
            title.textContent = 'Change Email';
            label.textContent = 'New Email';
            input.type = 'email';
            input.value = currentUser.email;
            passwordGroup.classList.add('hidden');
            break;
        case 'password':
            title.textContent = 'Change Password';
            label.textContent = 'New Password';
            input.type = 'password';
            input.value = '';
            passwordGroup.classList.remove('hidden');
            break;
    }
    
    modal.classList.remove('hidden');
    input.focus();
}

// Show password modal
function showPasswordModal() {
    showEditModal('password');
}

// Handle edit submit
async function handleEditSubmit(e) {
    e.preventDefault();
    
    const input = document.getElementById('edit-input');
    const field = input.dataset.field;
    const value = input.value.trim();
    const error = document.getElementById('edit-error');
    
    if (!value) {
        error.textContent = 'This field is required.';
        return;
    }
    
    const data = {};
    
    if (field === 'password') {
        const currentPassword = document.getElementById('current-password').value;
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
        error.textContent = result.error.message;
    } else {
        document.getElementById('edit-modal').classList.add('hidden');
        error.textContent = '';
        await loadUser();
        showToast('Settings updated!', 'success');
    }
}

// Handle status submit
async function handleStatusSubmit(e) {
    e.preventDefault();
    
    const customStatus = document.getElementById('custom-status').value.trim();
    const customEmoji = document.getElementById('custom-emoji').value.trim();
    const status = document.getElementById('presence-status')?.value || 'online';
    
    const result = await PlexiAPI.updatePresence(status, customStatus || null, customEmoji || null);
    
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        showToast('Status updated!', 'success');
    }
}

// Handle presence submit
async function handlePresenceSubmit(e) {
    e.preventDefault();
    
    const status = document.getElementById('presence-status').value;
    const result = await PlexiAPI.updatePresence(status);
    
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        showToast('Presence updated!', 'success');
    }
}

// Copy user ID
function copyUserId() {
    if (currentUser?.id) {
        navigator.clipboard.writeText(currentUser.id);
        showToast('User ID copied!', 'success');
    }
}

// Utility functions
function getAvatarColor(id) {
    const colors = ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6'];
    const index = parseInt(id.slice(-2), 16) % colors.length;
    return colors[index];
}

function formatDate(timestamp) {
    if (!timestamp) return 'Unknown';
    const date = new Date(timestamp * 1000);
    return date.toLocaleString();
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

// Make functions globally available
window.revokeSession = revokeSession;
window.copyUserId = copyUserId;

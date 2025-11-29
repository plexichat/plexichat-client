/**
 * PlexiChat Web Client - Settings Page
 */

// State
let currentUser = null;

// DOM Elements
const sections = document.querySelectorAll('.settings-section');
const navLinks = document.querySelectorAll('.settings-nav a[data-section]');

// Initialize
document.addEventListener('DOMContentLoaded', init);

async function init() {
    await loadUser();
    setupNavigation();
    setupForms();
    setupLogout();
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
    
    const avatar = document.getElementById('account-avatar');
    if (currentUser.avatar_url) {
        avatar.style.backgroundImage = `url(${currentUser.avatar_url})`;
        avatar.style.backgroundSize = 'cover';
    } else {
        avatar.style.background = getAvatarColor(currentUser.id);
    }
    
    // 2FA status
    const status2fa = document.getElementById('2fa-status');
    const btn2fa = document.getElementById('setup-2fa-btn');
    if (currentUser.totp_enabled) {
        status2fa.textContent = 'Two-factor authentication is enabled.';
        btn2fa.textContent = 'Disable 2FA';
    } else {
        status2fa.textContent = 'Two-factor authentication is not enabled.';
        btn2fa.textContent = 'Enable 2FA';
    }
}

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
    
    // Change password button
    document.getElementById('change-password-btn').addEventListener('click', showPasswordModal);
    
    // Theme options
    document.querySelectorAll('input[name="theme"]').forEach(input => {
        input.addEventListener('change', (e) => {
            // Theme switching would be implemented here
            console.log('Theme changed to:', e.target.value);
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
    
    const result = await PlexiAPI.updatePresence('online', customStatus || null, customEmoji || null);
    
    if (result.error) {
        showToast(result.error.message, 'error');
    } else {
        showToast('Status updated!', 'success');
    }
}

// Utility functions
function getAvatarColor(id) {
    const colors = ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6'];
    const index = parseInt(id.slice(-2), 16) % colors.length;
    return colors[index];
}

function showToast(message, type = 'info') {
    // Create toast container if it doesn't exist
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

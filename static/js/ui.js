/**
 * PlexiChat UI Utilities - Toast, Modals, Context Menu
 */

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

function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('hidden');
        const firstInput = modal.querySelector('input:not([type="hidden"])');
        if (firstInput) firstInput.focus();
    }
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.add('hidden');
        const form = modal.querySelector('form');
        if (form) form.reset();
        const errors = modal.querySelectorAll('.error-message');
        errors.forEach(e => e.textContent = '');
    }
}

function closeAllModals() {
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
}

function setupModalCloseHandlers() {
    document.querySelectorAll('.modal').forEach(modal => {
        const overlay = modal.querySelector('.modal-overlay');
        if (overlay) {
            overlay.addEventListener('click', () => modal.classList.add('hidden'));
        }
        
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.classList.add('hidden'));
        });
    });
    
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllModals();
    });
}

const ContextMenu = {
    element: null,
    
    init() {
        this.element = document.getElementById('context-menu');
        document.addEventListener('click', () => this.hide());
        document.addEventListener('contextmenu', (e) => {
            if (!e.target.closest('.message') && !e.target.closest('.member-item') && 
                !e.target.closest('.channel-item') && !e.target.closest('.server-item')) {
                this.hide();
            }
        });
    },
    
    show(x, y, items) {
        if (!this.element) return;
        
        const itemsContainer = this.element.querySelector('.context-menu-items');
        itemsContainer.innerHTML = items.map(item => {
            if (item.separator) {
                return '<div class="context-menu-separator"></div>';
            }
            const dangerClass = item.danger ? 'danger' : '';
            return `<div class="context-menu-item ${dangerClass}" data-action="${item.action}">${item.label}</div>`;
        }).join('');
        
        itemsContainer.querySelectorAll('.context-menu-item').forEach(el => {
            el.addEventListener('click', () => {
                const action = el.dataset.action;
                const item = items.find(i => i.action === action);
                if (item && item.handler) item.handler();
                this.hide();
            });
        });
        
        this.element.style.left = `${Math.min(x, window.innerWidth - 200)}px`;
        this.element.style.top = `${Math.min(y, window.innerHeight - 300)}px`;
        this.element.classList.remove('hidden');
    },
    
    hide() {
        if (this.element) this.element.classList.add('hidden');
    }
};

const EmojiPicker = {
    element: null,
    callback: null,
    emojis: ['😀','😂','😍','🥰','😎','🤔','😢','😡','👍','👎','❤️','🔥','⭐','🎉','💯','🙏','👏','💪','🤝','✅','❌','⚠️','💡','🎯'],
    
    init() {
        this.element = document.getElementById('emoji-picker');
        const grid = document.getElementById('emoji-grid');
        if (grid) {
            grid.innerHTML = this.emojis.map(e => 
                `<div class="emoji-item" data-emoji="${e}">${e}</div>`
            ).join('');
            
            grid.addEventListener('click', (e) => {
                const item = e.target.closest('.emoji-item');
                if (item && this.callback) {
                    this.callback(item.dataset.emoji);
                    this.hide();
                }
            });
        }
        
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.emoji-picker') && !e.target.closest('.emoji-btn')) {
                this.hide();
            }
        });
    },
    
    show(x, y, callback) {
        if (!this.element) return;
        this.callback = callback;
        this.element.style.left = `${Math.min(x, window.innerWidth - 280)}px`;
        this.element.style.top = `${Math.min(y - 220, window.innerHeight - 250)}px`;
        this.element.classList.remove('hidden');
    },
    
    hide() {
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
    }
};

function getAvatarColor(id) {
    const colors = ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6'];
    const index = parseInt(String(id).slice(-2), 16) % colors.length;
    return colors[index];
}

function formatTimestamp(timestamp) {
    if (!timestamp) return '';
    // Timestamps from API are in milliseconds
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (diff < 604800000) return date.toLocaleDateString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function renderAvatar(element, user) {
    if (!element || !user) return;
    if (user.avatar_url) {
        element.style.backgroundImage = `url(${user.avatar_url})`;
        element.style.backgroundSize = 'cover';
        element.style.backgroundPosition = 'center';
    } else {
        element.style.background = getAvatarColor(user.id);
        element.style.backgroundImage = 'none';
    }
}

function applyTheme(theme, syncToCloud = false) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('plexichat-theme', theme);
    
    // Sync to cloud if requested (debounced in caller)
    if (syncToCloud && typeof PlexiAPI !== 'undefined') {
        PlexiAPI.setSetting('theme', theme).catch(err => {
            console.warn('Failed to sync theme to cloud:', err);
        });
    }
}

function applyAccentColor(color, syncToCloud = false) {
    document.documentElement.style.setProperty('--accent', color);
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    const hover = `#${Math.min(255, r + 30).toString(16).padStart(2, '0')}${Math.min(255, g + 30).toString(16).padStart(2, '0')}${Math.min(255, b + 30).toString(16).padStart(2, '0')}`;
    document.documentElement.style.setProperty('--accent-hover', hover);
    localStorage.setItem('plexichat-accent', color);
    
    // Sync to cloud if requested
    if (syncToCloud && typeof PlexiAPI !== 'undefined') {
        PlexiAPI.setSetting('accent_color', color).catch(err => {
            console.warn('Failed to sync accent color to cloud:', err);
        });
    }
}

function loadSavedTheme() {
    // Load from localStorage first for instant display
    const theme = localStorage.getItem('plexichat-theme') || 'dark';
    const accent = localStorage.getItem('plexichat-accent') || '#e94560';
    applyTheme(theme);
    applyAccentColor(accent);
}

async function loadCloudSettings() {
    // Load settings from cloud and apply if different from local
    if (typeof PlexiAPI === 'undefined') return;
    
    try {
        const result = await PlexiAPI.getSettings();
        if (result.error) return;
        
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
            const isCompact = settings.compact_mode === 'true';
            if (isCompact !== (localStorage.getItem('plexichat-compact') === 'true')) {
                document.body.classList.toggle('compact-mode', isCompact);
                localStorage.setItem('plexichat-compact', isCompact);
            }
        }
        
        // Store any other settings for later use
        if (settings.sidebar_collapsed) {
            localStorage.setItem('plexichat-sidebar-collapsed', settings.sidebar_collapsed);
        }
        
        console.log('Cloud settings loaded:', Object.keys(settings).length, 'settings');
    } catch (err) {
        console.warn('Failed to load cloud settings:', err);
    }
}

// Debounced setting sync to avoid too many API calls
const _settingSyncTimers = {};
function syncSettingToCloud(key, value, delay = 1000) {
    if (_settingSyncTimers[key]) {
        clearTimeout(_settingSyncTimers[key]);
    }
    _settingSyncTimers[key] = setTimeout(() => {
        if (typeof PlexiAPI !== 'undefined') {
            PlexiAPI.setSetting(key, value).catch(err => {
                console.warn(`Failed to sync ${key} to cloud:`, err);
            });
        }
    }, delay);
}

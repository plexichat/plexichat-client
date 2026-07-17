/**
 * Plexichat UI Utilities - Toast, Modals, Context Menu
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

const PCX_LOADING_MESSAGES = [
    { msg: 'Spinning our rust...', weight: 5 },
    { msg: 'Booting the floppies...', weight: 5 },
    { msg: 'Rewriting in Zig...', weight: 3 },
    { msg: 'Making the paperclips...', weight: 5 },
    { msg: 'Spinning the spinners...', weight: 4 },
    { msg: 'Rifling through the archives...', weight: 4 },
    { msg: 'Calibrating the quantum...', weight: 2 },
    { msg: 'Polishing the pixels...', weight: 4 },
    { msg: 'Herding the electrons...', weight: 3 },
    { msg: 'Aligning the duct tape...', weight: 3 },
    { msg: 'Loading more RAM...', weight: 4 },
    { msg: 'Counting the beans...', weight: 3 },
    { msg: 'Sharpening the pencils...', weight: 2 },
    { msg: 'Asking the oracle...', weight: 2 },
    { msg: 'Compiling the compiler...', weight: 2 },
    { msg: 'Wrangling the WebSockets...', weight: 4 },
    { msg: 'Negotiating with Redis...', weight: 3 },
    { msg: 'Bribing the load balancer...', weight: 2 },
];

function getLoadingMessage(fallback = 'Loading...') {
    if (fallback && fallback !== 'Loading...') return fallback;
    const total = PCX_LOADING_MESSAGES.reduce((sum, item) => sum + item.weight, 0);
    let value = Math.random() * total;
    for (const item of PCX_LOADING_MESSAGES) {
        value -= item.weight;
        if (value <= 0) return item.msg;
    }
    return fallback;
}

function renderSpinner(size = 'md', variant = 'orbital') {
    const normalizedSize = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
    if (variant === 'dots') {
        return `<span class="pcx-dots pcx-dots--${normalizedSize}" aria-hidden="true"><span></span><span></span><span></span></span>`;
    }
    if (variant === 'morph') {
        return `<span class="pcx-morph pcx-morph--${normalizedSize}" aria-hidden="true"></span>`;
    }
    if (variant === 'sweep') {
        const px = normalizedSize === 'sm' ? 18 : normalizedSize === 'lg' ? 40 : 28;
        const stroke = normalizedSize === 'lg' ? 2 : 2.5;
        return `<span class="pcx-sweep pcx-sweep--${normalizedSize}" aria-hidden="true"><svg width="${px}" height="${px}" viewBox="0 0 28 28"><circle cx="14" cy="14" r="11" stroke="var(--border)" stroke-width="${stroke}" fill="none"/><circle cx="14" cy="14" r="11" fill="none" stroke="var(--pcx-loader-teal)" stroke-width="${stroke}" stroke-linecap="round" class="trail"/><circle cx="14" cy="14" r="11" fill="none" stroke="var(--pcx-loader-purple)" stroke-width="${stroke}" stroke-linecap="round" class="trail-2"/></svg></span>`;
    }

    const px = normalizedSize === 'sm' ? 18 : normalizedSize === 'lg' ? 40 : 28;
    const stroke = normalizedSize === 'lg' ? 1.8 : 2.2;
    return `<span class="pcx-spinner pcx-orbital pcx-spinner-${normalizedSize}" aria-hidden="true"><svg width="${px}" height="${px}" viewBox="0 0 28 28"><g class="arc-group"><path d="M7 9 C10.5 4.5 17.5 4.5 21 9" stroke="var(--pcx-loader-teal)" stroke-width="${stroke}" fill="none" stroke-linecap="round"/><path d="M21 19 C17.5 23.5 10.5 23.5 7 19" stroke="var(--pcx-loader-teal)" stroke-width="${stroke}" fill="none" stroke-linecap="round"/><g class="node-l"><circle cx="7" cy="14" r="2.5" fill="var(--pcx-loader-purple)"/></g><g class="node-r"><circle cx="21" cy="14" r="2.5" fill="var(--pcx-loader-purple)"/></g></g><circle class="core" cx="14" cy="14" r="3.5" fill="var(--pcx-loader-core)"/></svg></span>`;
}

function renderLoadingBlock(message = 'Loading...', options = {}) {
    const variant = options.variant || 'orbital';
    const size = options.size || 'md';
    const text = getLoadingMessage(message);
    return `<div class="skeleton-loading-overlay pcx-loading-overlay">${renderSpinner(size, variant)}<span class="pcx-loading-message">${escapeHtml(text)}</span></div>`;
}

function renderInlineLoading(message = 'Loading...', variant = 'dots') {
    return `<span class="inline-loading">${renderSpinner('sm', variant)}<span class="pcx-loading-message">${escapeHtml(message)}</span></span>`;
}

function renderMenuLoading(message = 'Loading...') {
    return `<div class="pcx-loading-bar pcx-menu-loading">${renderSpinner('sm', 'morph')}<span class="pcx-loading-message">${escapeHtml(message)}</span></div>`;
}

function showElementLoading(container, message = 'Loading...') {
    if (!container) return;
    container.innerHTML = '';
    container.setAttribute('data-loading', 'true');

    const el = document.createElement('div');
    el.className = 'skeleton-loading-overlay pcx-loading-overlay';
    el.innerHTML = `${renderSpinner('md', 'orbital')}<span class="pcx-loading-message">${escapeHtml(getLoadingMessage(message))}</span>`;
    container.appendChild(el);
}

function hideElementLoading(container) {
    if (container) container.removeAttribute('data-loading');
}

function renderSkeletonChannels(count = 5) {
    const html = [];
    for (let i = 0; i < count; i++) {
        const variant = i % 3 === 0 ? 'short' : i % 3 === 1 ? 'medium' : 'long';
        const widthClass = `skeleton-channel-${variant}`;
        html.push(`<div class="skeleton-channel-row ${widthClass}"></div>`);
    }
    return html.join('');
}

function renderSkeletonMessages(count = 8) {
    const html = [];
    for (let i = 0; i < count; i++) {
        const isMine = i % 4 === 0;
        const rowStyle = isMine ? 'flex-row-reverse' : '';
        html.push(`
            <div class="skeleton-message-row ${rowStyle}">
                <div class="skeleton-avatar"></div>
                <div class="skeleton-message-body">
                    <div class="skeleton skeleton-text skeleton-line" style="width: ${60 + Math.random() * 20}%;"></div>
                    <div class="skeleton skeleton-text skeleton-line" style="width: ${40 + Math.random() * 30}%;"></div>
                    <div class="skeleton skeleton-text skeleton-line" style="width: ${30 + Math.random() * 25}%;"></div>
                </div>
            </div>
        `);
    }
    return html.join('');
}

function renderSkeletonMembers(count = 8) {
    const html = [];
    for (let i = 0; i < count; i++) {
        html.push(`
            <div class="skeleton-member-row">
                <div class="skeleton-avatar" style="width: 32px; height: 32px;"></div>
                <div class="skeleton skeleton-text" style="width: 100px; height: 12px;"></div>
            </div>
        `);
    }
    return html.join('');
}

function renderSkeletonUserPanel() {
    return `
        <div class="skeleton-user-panel">
            <div class="skeleton-avatar" style="width: 32px; height: 32px;"></div>
            <div style="flex: 1; min-width: 0;">
                <div class="skeleton skeleton-text" style="width: 70%; height: 12px; margin-bottom: 4px;"></div>
                <div class="skeleton skeleton-text" style="width: 45%; height: 10px;"></div>
            </div>
        </div>
    `;
}

function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('hidden');
        const firstInput = modal.querySelector('input:not([type="hidden"])');
        if (firstInput) firstInput.focus();
    }
}

function escapeCssSelector(value) {
    const rawValue = String(value ?? '');
    if (window.CSS?.escape) {
        return window.CSS.escape(rawValue);
    }
    return rawValue.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.add('hidden');
        const form = modal.querySelector('form');
        if (form) form.reset();
        const errors = modal.querySelectorAll('.error-message');
        errors.forEach(e => e.textContent = '');
        if (modalId === 'create-channel-modal' && typeof window.resetCreateChannelModal === 'function') {
            window.resetCreateChannelModal();
        }
    }
}

function closeAllModals() {
    document.querySelectorAll('.modal[id]').forEach((modal) => closeModal(modal.id));
}

function setupModalCloseHandlers() {
    document.querySelectorAll('.modal').forEach(modal => {
        const overlay = modal.querySelector('.modal-overlay');
        if (overlay) {
            overlay.addEventListener('click', () => {
                if (modal.dataset.persistent !== 'true') {
                    closeModal(modal.id);
                }
            });
        }

        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal.dataset.persistent !== 'true') {
                    closeModal(modal.id);
                }
            });
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal:not(.hidden)').forEach(modal => {
                if (modal.dataset.persistent !== 'true') {
                    closeModal(modal.id);
                }
            });
        }
    });
}

window.escapeCssSelector = escapeCssSelector;

function showForceUsernameChangeModal() {
    const modalId = 'force-username-change-modal';
    let modal = document.getElementById(modalId);

    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'modal';
        modal.setAttribute('data-persistent', 'true');

        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning">
                <div class="modal-header">
                    <h2>Username Change Required</h2>
                </div>
                <div class="modal-body">
                    <p>Your username has been flagged for a change (likely due to policy violation). Please choose a new username to continue.</p>
                    <div class="form-group">
                        <label for="new-forced-username">New Username</label>
                        <input type="text" id="new-forced-username" class="form-control" placeholder="Enter new username">
                        <div id="forced-username-error" class="error-message"></div>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-primary" id="btn-submit-forced-username">Update Username</button>
                    <button class="btn btn-secondary" id="btn-logout-forced-username" type="button">Logout</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const submitBtn = modal.querySelector('#btn-submit-forced-username');
        const input = modal.querySelector('#new-forced-username');
        const errorDiv = modal.querySelector('#forced-username-error');

        const submit = async () => {
            const newUsername = input.value.trim();
            if (!newUsername) {
                errorDiv.textContent = 'Username is required';
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Updating...';
            errorDiv.textContent = '';

            try {
                // Call API to update username
                const result = await PlexiAPI.updateMe({ username: newUsername });

                if (result.error) {
                    throw new Error(result.error.message);
                }

                // If success, reload to refresh state and remove flag
                window.location.reload();
            } catch (err) {
                errorDiv.textContent = err.message || 'Failed to update username';
                submitBtn.disabled = false;
                submitBtn.textContent = 'Update Username';
            }
        };

        submitBtn.addEventListener('click', submit);
        modal.querySelector('#btn-logout-forced-username')?.addEventListener('click', () => PlexiAPI.logout());
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') submit();
        });
    }

    modal.classList.remove('hidden');
}

let _rateLimitModalLastShown = 0;

function showRateLimitModal(info = {}) {
    const modalId = 'rate-limit-modal';
    const now = Date.now();

    // Debounce: avoid spamming the modal when many requests get limited at once.
    if (now - _rateLimitModalLastShown < 4000) return;
    _rateLimitModalLastShown = now;

    const endpoint = String(info.endpoint || 'unknown endpoint');
    const bucket = String(info.bucket || endpoint);
    const retryAfter = info.retryAfter != null ? info.retryAfter : null;
    const remaining = info.remaining != null ? info.remaining : 'n/a';
    const reset = info.reset != null ? info.reset : null;

    let resetText = 'n/a';
    if (reset != null && !isNaN(parseInt(reset, 10))) {
        const resetTs = parseInt(reset, 10) * 1000;
        const diff = Math.max(0, Math.round((resetTs - Date.now()) / 1000));
        resetText = `${diff}s`;
    }

    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'modal';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content modal-warning">
            <div class="modal-header">
                <h2>Woah there, slow down</h2>
                <button class="close-btn" data-close>&times;</button>
            </div>
            <div class="modal-body">
                <p>You're sending requests a little too quickly, so the server is rate limiting you. We'll automatically back off and retry shortly.</p>
                <dl class="rate-limit-details">
                    <div><dt>Type</dt><dd>${endpoint}</dd></div>
                    <div><dt>Bucket</dt><dd>${bucket}</dd></div>
                    <div><dt>Retry after</dt><dd>${retryAfter != null ? retryAfter + 's' : 'n/a'}</dd></div>
                    <div><dt>Remaining</dt><dd>${remaining}</dd></div>
                    <div><dt>Resets in</dt><dd>${resetText}</dd></div>
                </dl>
            </div>
            <div class="modal-actions">
                <button class="btn btn-primary" data-close>Got it</button>
            </div>
        </div>
    `;

    const close = () => modal.classList.add('hidden');
    modal.querySelector('.modal-overlay')?.addEventListener('click', close);
    modal.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));

    modal.classList.remove('hidden');
}

function showAccountSuspendedModal(reason = 'Your account has been suspended by an administrator.') {
    const modalId = 'account-suspended-modal';
    let modal = document.getElementById(modalId);

    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'modal';
        modal.setAttribute('data-persistent', 'true');

        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-danger">
                <div class="modal-header">
                    <h2>Account Suspended</h2>
                </div>
                <div class="modal-body">
                    <p id="suspension-reason"></p>
                    <p style="margin-top: 1rem; font-size: 0.875rem; color: var(--text-dim);">If you believe this is a mistake, please contact support.</p>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" id="btn-logout-suspended" type="button">Logout</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#btn-logout-suspended')?.addEventListener('click', () => PlexiAPI.logout());
    } else {
        document.getElementById('suspension-reason').textContent = reason;
    }

    document.getElementById('suspension-reason').textContent = reason;

    modal.classList.remove('hidden');
}

var ContextMenu = window.ContextMenu || {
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
            if (item.loading) {
                return `<div class="context-menu-item loading-item">${renderMenuLoading(item.label || 'Loading...')}</div>`;
            }
            const dangerClass = item.danger ? 'danger' : '';
            const iconClassAttr = item.iconClass ? ` ${escapeHtml(item.iconClass)}` : '';
            const iconHtml = item.icon ? `<i class="ph ph-${escapeHtml(item.icon)}${iconClassAttr}"></i>` : '';
            return `<div class="context-menu-item ${dangerClass}" data-action="${escapeAttribute(item.action)}">${iconHtml}<span class="context-menu-label">${escapeHtml(item.label)}</span></div>`;
        }).join('');

        itemsContainer.querySelectorAll('.context-menu-item:not(.loading-item)').forEach(el => {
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

    showLoading(x, y, message = 'Loading...') {
        this.show(x, y, [{ loading: true, label: message, action: 'loading' }]);
    },

    hide() {
        if (this.element) this.element.classList.add('hidden');
    }
};

const EmojiPicker = {
    element: null,
    callback: null,
    serverEmojis: [],
    currentServerId: null,
    currentCategory: 'Smileys',
    loadingServerEmojis: false,
    unicodeEmojis: {
        'Smileys': ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😙', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕', '😟', '🙁', '😮', '😯', '😲', '😳', '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖'],
        'Gestures': ['👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦵', '🦶', '👂', '🦻', '👃', '🧠', '🦷', '🦴', '👀', '👁️', '👅', '👄'],
        'People': ['👶', '👧', '🧒', '👦', '👩', '🧑', '👨', '👩‍🦱', '🧑‍🦱', '👨‍🦱', '👩‍🦰', '🧑‍🦰', '👨‍🦰', '👱‍♀️', '👱', '👱‍♂️', '👩‍🦳', '🧑‍🦲', '👨‍🦳', '👵', '🧓', '👴', '👲', '👳‍♀️', '👳', '👳‍♂️', '🧕', '👮‍♀️', '👮', '👮‍♂️', '👷‍♀️', '👷', '👷‍♂️', '💂‍♀️', '💂', '💂‍♂️', '🕵️‍♀️', '🕵️', '🕵️‍♂️', '👩‍⚕️', '🧑‍⚕️', '👨‍⚕️', '👩‍🌾', '🧑‍🌾', '👨‍🌾', '👩‍🍳', '🧑‍🍳', '👨‍🍳', '👩‍🎓', '🧑‍🎓', '👨‍🎓', '👩‍🎤', '🧑‍🎤', '👨‍🎤', '👩‍🏫', '🧑‍🏫', '👨‍🏫', '👩‍🏭', '🧑‍🏭', '👨‍🏭', '👩‍💻', '🧑‍💻', '👨‍💻', '👩‍💼', '🧑‍💼', '👨‍💼', '👩‍🔧', '🧑‍🔧', '👨‍🔧', '👩‍🔬', '🧑‍🔬', '👨‍🔬', '👩‍🎨', '🧑‍🎨', '👨‍🎨', '👩‍🚒', '🧑‍🚒', '👨‍🚒', '👩‍✈️', '🧑‍✈️', '👨‍✈️', '👩‍🚀', '🧑‍🚀', '👨‍🚀', '👩‍⚖️', '🧑‍⚖️', '👨‍⚖️', '👰', '🤵', '👸', '🤴', '🥷', '🦸‍♀️', '🦸', '🦸‍♂️', '🦹‍♀️', '🦹', '🦹‍♂️', '🤶', '🎅', '🧙‍♀️', '🧙', '🧙‍♂️', '🧝‍♀️', '🧝', '🧝‍♂️', '🧛‍♀️', '🧛', '🧛‍♂️', '🧟‍♀️', '🧟', '🧟‍♂️', '🧞‍♀️', '🧞', '🧞‍♂️', '🧜‍♀️', '🧜', '🧜‍♂️', '🧚‍♀️', '🧚', '🧚‍♂️', '👼', '🤰', '🤱', '👩‍🍼', '🧑‍🍼', '👨‍🍼'],
        'Nature': ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐽', '🐸', '🐵', '🙈', '🙉', '🙊', '🐒', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪱', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🪲', '🪳', '🕷️', '🕸️', '🦂', '🐢', '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🐆', '🦓', '🦍', '🦧', '🐘', '🦛', '🦏', '🐪', '🐫', '🦒', '🦘', '🦬', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🦙', '🐐', '🦌', '🐕', '🐩', '🦮', '🐕‍🦺', '🐈', '🐈‍⬛', '🐓', '🦃', '🦚', '🦜', '🦢', '🦩', '🕊️', '🐇', '🦝', '🦨', '🦡', '🦫', '🦦', '🦥', '🐁', '🐀', '🐿️', '🦔', '🐾', '🐉', '🐲', '🌵', '🎄', '🌲', '🌳', '🌴', '🌱', '🌿', '☘️', '🍀', '🎍', '🪴', '🎋', '🍃', '🍂', '🍁', '🍄', '🐚', '🪨', '🌾', '💐', '🌷', '🌹', '🥀', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝', '🌛', '🌜', '🌚', '🌕', '🌖', '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌙', '🌎', '🌍', '🌏', '🪐', '💫', '⭐', '🌟', '✨', '⚡', '☄️', '💥', '🔥', '🌪️', '🌈', '☀️', '🌤️', '⛅', '🌥️', '☁️', '🌦️', '🌧️', '⛈️', '🌩️', '🌨️', '❄️', '☃️', '⛄', '🌬️', '💨', '💧', '💦', '☔', '☂️', '🌊', '🌫️'],
        'Food': ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🫑', '🌽', '🥕', '🫒', '🧄', '🧅', '🍄', '🥜', '🫘', '🌰', '🍞', '🥐', '🥖', '🫓', '🥨', '🥯', '🥞', '🧇', '🧀', '🍖', '🍗', '🥩', '🥓', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🫔', '🥙', '🧆', '🥚', '🍳', '🥘', '🍲', '🫕', '🥣', '🥗', '🍿', '🧈', '🧂', '🥫', '🍱', '🍘', '🍙', '🍚', '🍛', '🍜', '🍝', '🍠', '🍢', '🍣', '🍤', '🍥', '🥮', '🍡', '🥟', '🥠', '🥡', '🦀', '🦞', '🦐', '🦑', '🍦', '🍧', '🍨', '🍩', '🍪', '🎂', '🍰', '🧁', '🥧', '🍫', '🍬', '🍭', '🍮', '🍯', '🍼', '🥛', '☕', '🫖', '🍵', '🍶', '🍾', '🍷', '🍸', '🍹', '🍺', '🍻', '🥂', '🥃', '🥤', '🧋', '🧃', '🧉', '🧊', '🥢', '🍽️', '🍴', '🥄', '🫙'],
        'Activities': ['🎃', '🎄', '🎆', '🎇', '🧨', '✨', '🎈', '🎉', '🎊', '🎋', '🎍', '🎎', '🎏', '🎐', '🎑', '🧧', '🎀', '🎁', '🎗️', '🎟️', '🎫', '🎖️', '🏆', '🏅', '🥇', '🥈', '🥉', '⚽', '⚾', '🥎', '🏀', '🏐', '🏈', '🏉', '🎾', '🏸', '🏒', '🏑', '🏏', '🥍', '🏹', '🎣', '🤿', '🥊', '🥋', '⛸️', '🎿', '🛷', '🥌', '🎯', '🪀', '🪁', '🎮', '🕹️', '🎰', '🎲', '🧩', '🧸', '🪅', '🪩', '🪆', '🎨', '🖼️', '🧵', '🪡', '🧶', '🎹', '🥁', '🪘', '🎷', '🎺', '🎸', '🪕', '🎻', '🪗', '🎬', '🎤', '🎧', '📻', '♟️', '🎳'],
        'Travel': ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🛵', '🏍️', '🛺', '🚲', '🛴', '🛹', '🛼', '⛽', '🚨', '🚥', '🚦', '🛑', '🚧', '⚓', '⛵', '🚤', '🛳️', '⛴️', '🚢', '✈️', '🛩️', '🛫', '🛬', '🪂', '💺', '🚁', '🚟', '🚠', '🚡', '🚀', '🛸', '🛰️', '🌠', '🌌', '🗺️', '🗿', '🗽', '🗼', '🏰', '🏯', '🏟️', '🎡', '🎢', '🎠', '⛲', '🏖️', '🏝️', '🏜️', '🌋', '⛰️', '🏔️', '🛤️', '🛣️', '🗾', '🎑', '🏞️', '🌅', '🌄', '🌠', '🎇', '🎆', '🌇', '🌆', '🌃', '🌌', '🌉', '🌁'],
        'Objects': ['⌚', '📱', '📲', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '🖲️', '🕹️', '🗜️', '💽', '💾', '💿', '📀', '📼', '📷', '📸', '📹', '🎥', '📽️', '🎞️', '📞', '☎️', '📟', '📠', '📺', '📻', '🎙️', '🎚️', '🎛️', '🧭', '⏱️', '⏲️', '⏰', '🕰️', '⌛', '⏳', '📡', '🔋', '🔌', '💡', '🔦', '🕯️', '🪔', '🧯', '🛢️', '💸', '💵', '💴', '💶', '💷', '🪙', '💰', '💳', '💎', '⚖️', '🪜', '🧰', '🪛', '🔧', '🔨', '⚒️', '🛠️', '⛏️', '🪚', '🔩', '⚙️', '🪝', '🧱', '⛓️', '🧲', '🔫', '💣', '🪓', '🔪', '🗡️', '⚔️', '🛡️', '⚰️', '🪦', '⚱️', '🏺', '🔮', '📿', '🧿', '💈', '⚗️', '🔭', '🔬', '🕳️', '🩹', '🩺', '💊', '💉', '🩸', '🧬', '🦠', '🧫', '🧪', '🌡️', '🧹', '🪠', '🧺', '🧻', '🚽', '🚰', '🚿', '🛁', '🛀', '🧼', '🪥', '🪒', '🧽', '🪣', '🧴', '🛎️', '🔑', '🗝️', '🚪', '🪑', '🛋️', '🛏️', '🛌', '🖼️', '🪞', '🪟', '🛍️', '🛒', '✉️', '📩', '📨', '📧', '💌', '📥', '📤', '📦', '🏷️', '🪧', '📪', '📫', '📬', '📭', '📮', '📯', '📜', '📃', '📄', '📑', '📊', '📈', '📉', '🗒️', '🗓️', '📆', '📅', '🗑️', '📇', '🗃️', '🗳️', '🗄️', '📋', '📁', '📂', '🗂️', '🗞️', '📰', '📓', '📔', '📒', '📕', '📗', '📘', '📙', '📚', '📖', '🔖', '🧷', '🔗', '📎', '🖇️', '📐', '📏', '🧮', '📌', '📍', '🚩', '🎌', '🏳️', '🏴', '🏴‍☠️', '🔐', '🔒', '🔓', '🔏', '🖊️', '🖋️', '✒️', '📝', '✏️', '🖍️', '🖌️', '🔍', '🔎'],
        'Symbols': ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎', '☯️', '☦️', '🛐', '⛎', '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺', '🈷️', '✴️', '🆚', '💮', '🉐', '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲', '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌', '⭕', '📛', '🚫', '💯', '💢', '♨️', '🚷', '🚯', '🚳', '🚱', '🔞', '📵', '🚭', '❗', '❕', '❓', '❔', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️', '🚸', '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ', '🌀', '💤', '🏧', '🚾', '♿', '🅿️', '🛗', '🈳', '🈂️', '🛂', '🛃', '🛄', '🛅', '🚹', '🚺', '🚼', '⚧️', '🚻', '🚮', '🎦', '📶', '🈁', '🔣', 'ℹ️', '🔤', '🔡', '🔠', '🆖', '🆗', '🆙', '🆒', '🆕', '🆓', '0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟', '🔢', '#️⃣', '*️⃣', '⏏️', '▶️', '⏸️', '⏯️', '⏹️', '⏺️', '⏭️', '⏮️', '⏩', '⏪', '⏫', '⏬', '◀️', '🔼', '🔽', '➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '↙️', '↖️', '↕️', '↔️', '↪️', '↩️', '⤴️', '⤵️', '🔀', '🔁', '🔂', '🔄', '🔃', '🎵', '🎶', '➕', '➖', '➗', '✖️', '♾️', '💲', '💱', '™️', '©️', '®️', '🔚', '🔙', '🔛', '🔝', '🔜', '〰️', '➰', '➿', '✔️', '☑️', '🔘', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '🔺', '🔻', '🔸', '🔹', '🔶', '🔷', '🔳', '🔲', '▪️', '▫️', '◾️', '◽️', '◼️', '◻️', '🟫', '🟪', '🟥', '🟧', '🟨', '🟩', '🟦']
    },

    init() {
        this.element = document.getElementById('emoji-picker');
        if (!this.element) return;

        // Ensure proper HTML structure
        this.element.innerHTML = `
            <div class="emoji-picker-header">
                <div class="emoji-picker-tabs" id="emoji-category-tabs"></div>
            </div>
            <div id="emoji-grid" class="emoji-grid"></div>
        `;

        this._renderTabs();
        this._renderPicker();
        this._setupEventListeners();
    },

    _renderTabs() {
        const tabsContainer = document.getElementById('emoji-category-tabs');
        if (!tabsContainer) return;

        const categories = [];
        if (this.serverEmojis.length > 0) categories.push('Server');
        categories.push(...Object.keys(this.unicodeEmojis));

        const html = categories.map(cat =>
            `<div class="emoji-tab${this.currentCategory === cat ? ' active' : ''}" data-category="${escapeAttribute(cat)}">${this._getCategoryIcon(cat)}</div>`
        ).join('');

        tabsContainer.innerHTML = html;
    },

    _getCategoryIcon(cat) {
        switch (cat) {
            case 'Server': return '<i class="ph ph-house"></i>';
            case 'Smileys': return '<i class="ph ph-smiley"></i>';
            case 'Gestures': return '<i class="ph ph-thumbs-up"></i>';
            case 'People': return '<i class="ph ph-user"></i>';
            case 'Nature': return '<i class="ph ph-tree"></i>';
            case 'Food': return '<i class="ph ph-hamburger"></i>';
            case 'Activities': return '<i class="ph ph-soccer-ball"></i>';
            case 'Travel': return '<i class="ph ph-car"></i>';
            case 'Objects': return '<i class="ph ph-lightbulb"></i>';
            case 'Symbols': return '<i class="ph ph-heart"></i>';
            default: return '<i class="ph ph-question"></i>';
        }
    },

    _renderPicker() {
        const grid = document.getElementById('emoji-grid');
        if (!grid) return;

        let html = '';

        if (this.currentCategory === 'Server') {
            html += '<div class="emoji-category"><div class="emoji-category-title">Server Emojis</div><div class="emoji-category-grid">';
            if (this.loadingServerEmojis) {
                html += renderMenuLoading('Loading server emoji...');
            } else if (this.serverEmojis.length === 0) {
                html += '<div class="emoji-empty">No server emojis available</div>';
            } else {
                html += this.serverEmojis.map(e =>
                    `<div class="emoji-item custom-emoji" data-emoji="${escapeAttribute(`<:${e.name}:${e.id}>`)}" data-custom="true" title=":${escapeAttribute(e.name)}:">
                        <img src="${sanitizeUrl(getAuthenticatedMediaUrl(e.url))}" alt=":${escapeAttribute(e.name)}:" loading="lazy">
                    </div>`
                ).join('');
            }
            html += '</div></div>';
        } else {
            const emojis = this.unicodeEmojis[this.currentCategory] || [];
            html += `<div class="emoji-category"><div class="emoji-category-title">${this.currentCategory}</div><div class="emoji-category-grid">`;
            html += emojis.map(e =>
                `<div class="emoji-item" data-emoji="${escapeAttribute(e)}">${escapeHtml(e)}</div>`
            ).join('');
            html += '</div></div>';
        }

        grid.innerHTML = html;
    },

    _setupEventListeners() {
        this.element.addEventListener('click', (e) => {
            // Stop propagation to prevent document-level hide handler from firing
            e.stopPropagation();

            // Handle tab clicks
            const tab = e.target.closest('.emoji-tab');
            if (tab) {
                this.currentCategory = tab.dataset.category;
                this._renderTabs();
                this._renderPicker();
                return;
            }

            // Handle emoji clicks
            const item = e.target.closest('.emoji-item');
            if (item && this.callback) {
                this.callback(item.dataset.emoji);
                this.hide();
            }
        });

        document.addEventListener('click', (e) => {
            if (this.element && !this.element.classList.contains('hidden')) {
                if (!e.target.closest('.emoji-picker') && !e.target.closest('.emoji-btn') && !e.target.closest('#status-emoji-btn')) {
                    this.hide();
                }
            }
        }, true); // Use capture phase to catch clicks before they trigger other things
    },

    async loadServerEmojis(serverId) {
        if (!serverId) {
            this.serverEmojis = [];
            this._renderTabs();
            this._renderPicker();
            return;
        }

        if (this.currentServerId === serverId && this.serverEmojis.length > 0) {
            return;
        }

        this.currentServerId = serverId;
        this.loadingServerEmojis = true;
        this.currentCategory = 'Server';
        this._renderTabs();
        this._renderPicker();

        if (typeof PlexiAPI === 'undefined') {
            this.serverEmojis = [];
            this.loadingServerEmojis = false;
            this._renderTabs();
            this._renderPicker();
            return;
        }

        try {
            const result = await PlexiAPI.getServerEmojis(serverId);
            if (result && !result.error && Array.isArray(result)) {
                this.serverEmojis = result.filter(e => e.available && e.url);
                if (this.serverEmojis.length > 0 && this.currentCategory === 'Smileys') {
                    this.currentCategory = 'Server';
                }
            } else {
                this.serverEmojis = [];
            }
        } catch (err) {
            console.warn('Failed to load server emojis:', err);
            this.serverEmojis = [];
        }

        this.loadingServerEmojis = false;
        this._renderTabs();
        this._renderPicker();
    },

    updateServerEmojis(serverId, emojis = []) {
        const normalized = Array.isArray(emojis)
            ? emojis.filter(e => e?.available && e?.url)
            : [];

        if (serverId && typeof PlexiAPI !== 'undefined') {
            PlexiAPI.warmCache?.(`/servers/${serverId}/emojis`, normalized);
        }

        if (String(this.currentServerId) !== String(serverId)) {
            return;
        }

        this.serverEmojis = normalized;
        if (this.currentCategory === 'Server' && normalized.length === 0) {
            this.currentCategory = 'Smileys';
        } else if (normalized.length > 0 && this.currentCategory === 'Smileys') {
            this.currentCategory = 'Server';
        }

        this._renderTabs();
        this._renderPicker();
    },

    show(x, y, callback, serverId = null) {
        if (!this.element) {
            this.init();
        }
        if (!this.element) return;

        this.callback = callback;

        // Load server emojis if server changed
        if (serverId) {
            this.loadServerEmojis(serverId);
        } else {
            this.serverEmojis = [];
            if (this.currentCategory === 'Server') this.currentCategory = 'Smileys';
            this._renderTabs();
            this._renderPicker();
        }

        // Use requestAnimationFrame to ensure rendering is complete before measuring
        requestAnimationFrame(() => {
            const pickerWidth = 320;
            const pickerHeight = 350;

            let left = x;
            let top = y - pickerHeight - 10; // Default: above the button

            // If off-screen top, show below the button instead
            if (top < 10) {
                top = y + 20; // 20px offset for the button itself
            }

            // If off-screen right, shift left
            if (left + pickerWidth > window.innerWidth - 10) {
                left = window.innerWidth - pickerWidth - 10;
            }

            // If off-screen bottom (after shift), shift up
            if (top + pickerHeight > window.innerHeight - 10) {
                top = window.innerHeight - pickerHeight - 10;
            }

            // Ensure we don't go off the top/left edge at all
            left = Math.max(10, left);
            top = Math.max(10, top);

            this.element.style.left = `${left}px`;
            this.element.style.top = `${top}px`;
            this.element.classList.remove('hidden');
        });
    },

    hide() {
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
    },

    clearCache(serverId = null) {
        if (serverId && String(this.currentServerId) !== String(serverId)) {
            return;
        }
        this.serverEmojis = [];
        this.currentServerId = null;
        if (this.currentCategory === 'Server') {
            this.currentCategory = 'Smileys';
        }
    }
};

const StickerPicker = {
    element: null,
    callback: null,
    serverPacks: [],
    currentServerId: null,
    currentPackId: null,
    loadingServerStickers: false,

    init() {
        this.element = document.getElementById('sticker-picker');
        if (!this.element) {
             const container = document.createElement('div');
             container.id = 'sticker-picker';
             container.className = 'emoji-picker hidden'; 
             document.body.appendChild(container);
             this.element = container;
        }

        this.element.innerHTML = `
            <div class="emoji-picker-header">
                <div class="emoji-picker-tabs" id="sticker-pack-tabs"></div>
            </div>
            <div id="sticker-grid" class="emoji-grid"></div>
        `;

        this._setupEventListeners();
    },

    async loadServerStickers(serverId) {
        if (!serverId) {
            this.serverPacks = [];
            this._render();
            return;
        }

        if (this.currentServerId === serverId && this.serverPacks.length > 0) {
            return;
        }

        this.currentServerId = serverId;
        this.loadingServerStickers = true;
        this._render();

        if (typeof PlexiAPI === 'undefined') {
            this.serverPacks = [];
            this.loadingServerStickers = false;
            this._render();
            return;
        }

        try {
            const result = await PlexiAPI.getServerStickers(serverId);
            if (result && !result.error && Array.isArray(result)) {
                this.serverPacks = result;
                if (this.serverPacks.length > 0) {
                    this.currentPackId = this.serverPacks[0].id;
                }
            } else {
                this.serverPacks = [];
            }
        } catch (err) {
            console.warn('Failed to load server stickers:', err);
            this.serverPacks = [];
        }

        this.loadingServerStickers = false;
        this._render();
    },

    _render() {
        this._renderTabs();
        this._renderPicker();
    },

    _renderTabs() {
        const tabsContainer = document.getElementById('sticker-pack-tabs');
        if (!tabsContainer) return;

        if (this.loadingServerStickers) {
            tabsContainer.innerHTML = '<div class="emoji-tab active">...</div>';
            return;
        }

        if (this.serverPacks.length === 0) {
            tabsContainer.innerHTML = '<div class="emoji-tab active"><i class="ph ph-prohibit"></i></div>';
            return;
        }

        const html = this.serverPacks.map(pack => 
            `<div class="emoji-tab${this.currentPackId === pack.id ? ' active' : ''}" data-pack-id="${escapeAttribute(pack.id)}" title="${escapeAttribute(pack.name)}"><i class="ph ph-package"></i></div>`
        ).join('');

        tabsContainer.innerHTML = html;
    },

    _renderPicker() {
        const grid = document.getElementById('sticker-grid');
        if (!grid) return;

        if (this.loadingServerStickers) {
            grid.innerHTML = renderMenuLoading('Loading stickers...');
            return;
        }

        if (this.serverPacks.length === 0) {
            grid.innerHTML = '<div class="emoji-empty">No stickers available</div>';
            return;
        }

        const currentPack = this.serverPacks.find(p => p.id === this.currentPackId) || this.serverPacks[0];
        
        let html = `<div class="emoji-category"><div class="emoji-category-title">${escapeHtml(currentPack.name)}</div><div class="emoji-category-grid sticker-grid-layout">`; 
        
        if (currentPack.stickers.length === 0) {
             html += '<div class="emoji-empty">Pack is empty</div>';
        } else {
            html += currentPack.stickers.map(s => 
                `<div class="sticker-item" data-sticker-id="${escapeAttribute(s.id)}" title="${escapeAttribute(s.name)}" style="width: 80px; height: 80px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 5px;">
                    <img src="${sanitizeUrl(getAuthenticatedMediaUrl(s.url))}" alt="${escapeAttribute(s.name)}" loading="lazy" style="max-width: 100%; max-height: 100%; object-fit: contain;">
                </div>`
            ).join('');
        }
        
        html += '</div></div>';
        grid.innerHTML = html;
    },

    _setupEventListeners() {
        this.element.addEventListener('click', (e) => {
            e.stopPropagation();

            const tab = e.target.closest('.emoji-tab');
            if (tab && tab.dataset.packId) {
                this.currentPackId = tab.dataset.packId;
                this._render();
                return;
            }

            const item = e.target.closest('.sticker-item');
            if (item && this.callback) {
                this.callback(item.dataset.stickerId);
                this.hide();
            }
        });

        document.addEventListener('click', (e) => {
            if (this.element && !this.element.classList.contains('hidden')) {
                if (!e.target.closest('.emoji-picker') && !e.target.closest('.sticker-btn')) {
                    this.hide();
                }
            }
        }, true);
    },

    show(x, y, callback, serverId = null) {
        if (!this.element) {
            this.init();
        }
        if (!this.element) return;

        this.callback = callback;

        if (serverId) {
            this.loadServerStickers(serverId);
        } else {
            this.serverPacks = [];
            this._render();
        }

        requestAnimationFrame(() => {
            const pickerWidth = 320;
            const pickerHeight = 350;
            let left = x;
            let top = y - pickerHeight - 10;

            if (top < 10) top = y + 20;
            if (left + pickerWidth > window.innerWidth - 10) left = window.innerWidth - pickerWidth - 10;
            if (top + pickerHeight > window.innerHeight - 10) top = window.innerHeight - pickerHeight - 10;

            left = Math.max(10, left);
            top = Math.max(10, top);

            this.element.style.left = `${left}px`;
            this.element.style.top = `${top}px`;
            this.element.classList.remove('hidden');
        });
    },

    hide() {
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
    }
};

// Expose to window
window.EmojiPicker = EmojiPicker;
window.StickerPicker = StickerPicker;

/**
 * Global application constants loaded from server
 */
window.PLEXICHAT_CAPABILITIES = {
    avatars: {
        default_colors: ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6']
    }
};

function getAvatarColor(id) {
    const colors = window.PLEXICHAT_CAPABILITIES.avatars.default_colors;
    const index = parseInt(String(id).slice(-2), 16) % colors.length;
    return colors[index];
}

async function loadServerCapabilities() {
    if (typeof PlexiAPI === 'undefined') return;

    try {
        const caps = await PlexiAPI.getCapabilities();
        if (caps && !caps.error) {
            window.PLEXICHAT_CAPABILITIES = caps;
            console.log('Server capabilities loaded');
        }
    } catch (err) {
        console.warn('Failed to load server capabilities:', err);
    }
}

function formatTimestamp(timestamp, short = false, allowFuture = false) {
    if (!timestamp) return '';
    // Standardize to milliseconds if it's in seconds
    const normalizedTimestamp = timestamp < 10000000000 ? timestamp * 1000 : timestamp;
    const date = new Date(normalizedTimestamp);

    if (short) {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }

    const now = new Date();
    const diff = now - date;

    if (diff < 0) {
        const absDiff = Math.abs(diff);
        if (!allowFuture) {
            if (absDiff < 300000) return 'Just now';
            return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
        }
        if (absDiff < 60000) return 'In less than a minute';
        if (absDiff < 3600000) return `In ${Math.floor(absDiff / 60000)}m`;
        if (absDiff < 86400000) return `In ${Math.floor(absDiff / 3600000)}h`;
        return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    }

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

function escapeAttribute(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function sanitizeUrl(value, allowedSchemes = ['http:', 'https:', 'blob:', 'data:']) {
    if (!value) return '';

    try {
        const url = new URL(String(value), window.location.origin);
        return allowedSchemes.includes(url.protocol) ? url.toString() : '';
    } catch {
        return '';
    }
}

function sanitizeCssColor(value, fallback = '#6b7280') {
    const color = String(value ?? '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    if (/^rgba?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^hsla?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^[a-zA-Z-]+$/.test(color)) return color;
    return fallback;
}

window.showToast = showToast;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
window.escapeCssSelector = escapeCssSelector;
window.sanitizeUrl = sanitizeUrl;
window.sanitizeCssColor = sanitizeCssColor;

/**
 * Scroll to a rendered message by id and flash-highlight it.
 * Reused by the pinned-messages "Jump to Message", search results,
 * reply jumps, and the Bookmarks modal.  Highlight re-uses the
 * existing `.message.highlight` CSS animation in messages.css.
 * @param {string|number} messageId
 */
function scrollToMessage(messageId) {
    if (!messageId) return;

    const attempt = () => {
        const safeId = typeof window.escapeCssSelector === "function"
            ? window.escapeCssSelector(messageId)
            : String(messageId ?? "");
        const el = document.querySelector(`[data-message-id="${safeId}"]`);
        if (!el) return false;

        el.scrollIntoView({ behavior: "smooth", block: "center" });
        // Remove then re-add so the CSS animation restarts on repeated clicks.
        el.classList.remove("highlight");
        void el.offsetWidth;
        el.classList.add("highlight");
        return true;
    };

    if (attempt()) return;
    // Message may not be rendered yet (e.g. we just switched channel and
    // the async render hasn't flushed).  Give it a tick and retry.
    setTimeout(attempt, 200);
}
window.scrollToMessage = scrollToMessage;

function renderMarkdown(text) {
    if (!text) return "";

    // ALWAY escape raw text first — this keeps any user-supplied HTML
    // inert and is the single source of truth for XSS safety.  Everything
    // below operates on the already-escaped string.
    let src = escapeHtml(text);

    // Pull raw code out FIRST so its contents are never interpreted as
    // markdown.  Sentinels use an unlikely token that escapeHtml can
    // never emit, so they can't collide with real content.
    const inlineCode = [];
    const codeBlocks = [];
    src = src.replace(/`([^`\n]+)`/g, (m, code) => {
        const i = inlineCode.push(code) - 1;
        return `%%MDI${i}%%`;
    });
    src = src.replace(/```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g, (m, code) => {
        const i = codeBlocks.push(code.replace(/\n$/, "")) - 1;
        return `%%MDB${i}%%`;
    });

    const applyInline = (s) => {
        if (!s) return "";
        // Links: [text](url) — URL is validated against the scheme allow-list.
        s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
            // Leave the internal "[Attachment: …](url)" convention untouched so
            // the downstream message-parser can render it with the rich
            // attachment renderer.
            if (/^Attachment:\s/.test(label)) return m;
            const safe = typeof sanitizeUrl === "function" ? sanitizeUrl(url) : url;
            if (!safe) return m;
            return `<a href="${escapeAttribute(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
        });
        // Bold: **text** or __text__
        s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
        // Italic: *text*
        s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
        // Italic: _text_ (not inside words like file_name)
        s = s.replace(/(^|[^a-zA-Z0-9_])_([^_]+)_(?=[^a-zA-Z0-9_]|$)/g, "$1<em>$2</em>");
        // Strikethrough: ~~text~~
        s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
        return s;
    };

    const lines = src.split("\n");
    const out = [];
    let listType = null;
    let listItems = [];
    const flushList = () => {
        if (!listItems.length) return;
        const tag = listType === "ol" ? "ol" : "ul";
        out.push(`<${tag}>` + listItems.map((it) => `<li>${applyInline(it)}</li>`).join("") + `</${tag}>`);
        listItems = [];
        listType = null;
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // Horizontal rule: --- / *** / ___
        if (/^(\s*[-*_]){3,}\s*$/.test(line)) { flushList(); out.push("<hr>"); continue; }

        // Headings: # .. ######
        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
            flushList();
            const lvl = heading[1].length;
            out.push(`<h${lvl}>${applyInline(heading[2])}</h${lvl}>`);
            continue;
        }

        // Blockquote: one or more consecutive &gt; lines (">" is escaped to &gt;)
        if (/^\s*&gt;\s?/.test(line)) {
            flushList();
            const quote = [];
            while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) {
                quote.push(lines[i].replace(/^\s*&gt;\s?/, ""));
                i++;
            }
            i--;
            out.push(`<blockquote>${applyInline(quote.join("<br>"))}</blockquote>`);
            continue;
        }

        // Lists: - / * / + or 1.
        const ul = line.match(/^\s*[-*+]\s+(.*)$/);
        const ol = line.match(/^\s*\d+.\s+(.*)$/);
        if (ul || ol) {
            const type = ul ? "ul" : "ol";
            if (listType && listType !== type) flushList();
            listType = type;
            listItems.push(ul ? ul[1] : ol[1]);
            continue;
        }

        flushList();
        if (line.trim() === "") continue;

        // Paragraph: gather consecutive plain lines.
        const para = [line];
        i++;
        while (
            i < lines.length &&
            lines[i].trim() !== "" &&
            !/^(#{1,6})\s/.test(lines[i]) &&
            !/^\s*&gt;\s?/.test(lines[i]) &&
            !/^\s*[-*+]\s+/.test(lines[i]) &&
            !/^\s*\d+.\s+/.test(lines[i]) &&
            !/^(\s*[-*_]){3,}\s*$/.test(lines[i])
        ) {
            para.push(lines[i]);
            i++;
        }
        i--;
        out.push(`<p>${applyInline(para.join("<br>"))}</p>`);
    }
    flushList();

    let html = out.join("");
    html = html.replace(/%%MDI(\d+)%%/g, (m, i) => `<code class="md-inline-code">${inlineCode[+i]}</code>`);
    html = html.replace(/%%MDB(\d+)%%/g, (m, i) => `<pre class="md-code-block"><code>${codeBlocks[+i]}</code></pre>`);
    return html;
}
window.renderMarkdown = renderMarkdown;

/**
 * Add auth token to media URLs and ensure absolute URL for API endpoints
 */
function getAuthenticatedMediaUrl(url) {
    if (!url) return url;

    // If it's a relative API URL, make it absolute using the API base URL
    if (url.startsWith('/api/v1/')) {
        const baseUrl = (window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '').replace(/\/$/, '');
        // baseUrl already ends with /api/v1, so remove that prefix from url
        const endpoint = url.replace('/api/v1', '');
        url = baseUrl + endpoint;
    }

    // SECURITY: Do NOT add token to URL query parameters
    // Tokens in URLs are leaked via Referer headers, browser history, and server logs.
    // Use Authorization header with fetch/Blob URLs instead.

    return url;
}

/**
 * Get avatar URL by user ID
 * Avatars are stored in DB and served at /api/v1/avatars/users/{user_id}
 */
function getAvatarUrl(userId, cacheBust = null) {
    if (!userId) return null;
    const baseUrl = window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '';
    let url = `${baseUrl.replace(/\/$/, '')}/avatars/users/${userId}`;

    // Only use cache bust if explicitly provided or globally set (e.g. after upload)
    // We do NOT default to Date.now() to allow browser caching across reloads
    const v = cacheBust || window.AVATAR_CACHE_BUST;
    if (v) {
        url += `?v=${v}`;
    }

    return url;
}

/**
 * Get server icon URL by server ID
 * Server icons are stored in DB and served at /api/v1/avatars/servers/{server_id}
 */
function getServerIconUrl(serverId, cacheBust = null) {
    if (!serverId) return null;
    const baseUrl = window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || '';
    let url = `${baseUrl.replace(/\/$/, '')}/avatars/servers/${serverId}`;

    const v = cacheBust || window.AVATAR_CACHE_BUST;
    if (v) {
        url += `?v=${v}`;
    }

    return url;
}

/**
 * Force refresh all avatar URLs by updating the cache bust value
 * Call this after uploading a new avatar
 */
function refreshAvatarCache() {
    window.AVATAR_CACHE_BUST = Date.now();
}

/**
 * Get initials from a username (first 1-2 characters)
 */
function getAvatarInitials(username) {
    if (!username) return '?';
    const name = username.trim();
    if (name.length === 0) return '?';
    // Return first 2 characters, or just 1 if username is 1 char
    return name.substring(0, Math.min(2, name.length)).toUpperCase();
}

/**
 * Render avatar with image or initials fallback
 * Always tries to load avatar by user ID, falls back to initials on error
 */
function renderAvatar(element, user, showInitials = true) {
    if (!element || !user) return;

    const userId = user.id || user.user_id;
    const username = user.username || user.display_name || 'User';
    const initials = getAvatarInitials(username);

    // Clear element
    element.textContent = '';
    element.style.backgroundImage = 'none';
    element.style.background = getAvatarColor(userId);

    // Add initials as fallback (always present, hidden when image loads)
    if (showInitials) {
        const initialsEl = document.createElement('span');
        initialsEl.className = 'avatar-initials';
        initialsEl.textContent = initials;
        element.appendChild(initialsEl);
    }

    // Try to load avatar image
    if (userId) {
        const avatarUrl = getAvatarUrl(userId);
        const img = new Image();
        img.onload = () => {
            element.style.backgroundImage = `url(${avatarUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
            // Hide initials when image loads
            const initEl = element.querySelector('.avatar-initials');
            if (initEl) initEl.style.display = 'none';
        };
        // On error, initials remain visible (already set)
        img.src = avatarUrl;
    }
}

/**
 * Render avatar with initials for profile modal (larger size)
 */
function renderProfileAvatar(element, user) {
    renderAvatar(element, user, true);
}

/**
 * Load avatar by user ID into an element
 * Shows initials as fallback if avatar doesn't exist
 * Supports both background-image (div) and src (img)
 */
const _avatarLoadCache = new Map(); // Cache for loaded avatar URLs to avoid flickering/re-loading

function loadAvatarByUserId(element, userId, cacheBust = null) {
    if (!element || !userId) return;

    const avatarUrl = getAvatarUrl(userId, cacheBust);
    if (!avatarUrl) return;

    // Check cache first - if already loaded, apply immediately
    if (_avatarLoadCache.has(avatarUrl)) {
        const isImg = element.tagName.toLowerCase() === 'img';
        if (isImg) {
            element.src = avatarUrl;
        } else {
            element.style.backgroundImage = `url(${avatarUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
        }
        const initEl = element.querySelector('.avatar-initials');
        if (initEl) initEl.style.display = 'none';
        return;
    }

    const isImg = element.tagName.toLowerCase() === 'img';

    const img = new Image();
    img.crossOrigin = 'anonymous'; // Enable CORS to prevent OpaqueResponseBlocking
    img.onload = () => {
        _avatarLoadCache.set(avatarUrl, true);
        if (isImg) {
            element.src = avatarUrl;
        } else {
            element.style.backgroundImage = `url(${avatarUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
        }
        // Hide initials when image loads
        const initEl = element.querySelector('.avatar-initials');
        if (initEl) initEl.style.display = 'none';
    };
    // On error, initials remain visible (already set in HTML)
    img.src = avatarUrl;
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

function applyLayoutMode(mode, syncToCloud = false) {
    if (window.PlexiTheme && typeof window.PlexiTheme.applyLayoutClass === 'function') {
        window.PlexiTheme.applyLayoutClass(document.body, mode);
    } else {
        document.body.classList.remove('theme-classic', 'theme-next', 'theme-mobile');
        document.body.classList.add('theme-' + mode);
        document.body.dataset.layoutMode = mode;
    }

    document.documentElement.setAttribute('data-layout-mode', mode);
    localStorage.setItem('plexichat-layout-mode', mode);
    setupSidebarToggle();
    document.dispatchEvent(new CustomEvent('layoutModeChange', { detail: { mode } }));

    // Sync to cloud if requested
    if (syncToCloud && typeof PlexiAPI !== 'undefined') {
        PlexiAPI.setSetting('layout_mode', mode).catch(err => {
            console.warn('Failed to sync layout mode to cloud:', err);
        });
    }
}

function applyAccentColor(color, syncToCloud = false) {
    const normalized = window.PlexiTheme && typeof window.PlexiTheme.applyAccentVariables === 'function'
        ? window.PlexiTheme.applyAccentVariables(color)
        : color;
    localStorage.setItem('plexichat-accent', normalized);

    // Sync to cloud if requested
    if (syncToCloud && typeof PlexiAPI !== 'undefined') {
        PlexiAPI.setSetting('accent_color', normalized).catch(err => {
            console.warn('Failed to sync accent color to cloud:', err);
        });
    }
}

function loadSavedTheme() {
    // Load from localStorage first for instant display. Defaults come
    // from theme-init.js so the three sources of truth (theme-init.js,
    // ui.js, settings.js) never drift apart again.
    const fallbackTheme =
        (window.PlexiTheme && window.PlexiTheme.getDefaultTheme && window.PlexiTheme.getDefaultTheme()) || 'ocean';
    const fallbackAccent =
        (window.PlexiTheme && window.PlexiTheme.getDefaultAccent && window.PlexiTheme.getDefaultAccent()) || '#4ade80';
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
function setupSidebarToggle() {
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

async function loadCloudSettings() {
    // Load settings from cloud and apply if different from local
    if (typeof PlexiAPI === 'undefined') return;

    // Fire off both requests in parallel
    const settingsPromise = PlexiAPI.getSettings();
    const messagingPromise = PlexiAPI.getMessagingSettings();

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
                const isCompact = settings.compact_mode === 'true';
                if (isCompact !== (localStorage.getItem('plexichat-compact') === 'true')) {
                    document.body.classList.toggle('compact-mode', isCompact);
                    localStorage.setItem('plexichat-compact', isCompact);
                }
            }

            // Apply cloud timestamp visibility
            if (settings.always_show_timestamps !== undefined) {
                const showTimestamps = settings.always_show_timestamps === 'true';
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
            if (settings.fixed_dm_id) {
                localStorage.setItem('plexichat-fixed-dm-id', settings.fixed_dm_id);
            }
            if (settings.last_dm_id) {
                localStorage.setItem('plexichat-last-dm', settings.last_dm_id);
            }
            if (settings.last_channel_id) {
                localStorage.setItem('plexichat-last-channel-id', settings.last_channel_id);
            }

            console.log('Cloud settings loaded');
        }
    } catch (err) {
        console.warn('Failed to load cloud settings:', err);
    }

    try {
        const msgResult = await messagingPromise;
        if (!msgResult.error) {
            AppState.messagingSettings = {
                read_receipts_enabled: msgResult.read_receipts_enabled ?? true,
                typing_indicators_enabled: msgResult.typing_indicators_enabled ?? true,
                compact_messages_enabled: msgResult.compact_messages_enabled ?? true
            };
            console.log('Messaging settings loaded');
        }
    } catch (err) {
        console.warn('Failed to load messaging settings:', err);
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
            // Special handling for messaging settings that have their own structured API
            if (key === 'read_receipts_enabled' || key === 'typing_indicators_enabled' || key === 'compact_messages_enabled') {
                const data = {};
                data[key] = value === 'true';
                PlexiAPI.updateMessagingSettings(data).catch(err => {
                    console.warn(`Failed to sync messaging setting ${key}:`, err);
                });
            } else {
                // Default to generic key-value store
                PlexiAPI.setSetting(key, value).catch(err => {
                    console.warn(`Failed to sync ${key} to cloud:`, err);
                });
            }
        }
    }, delay);
}

/**
 * Load server icon by server ID into an element
 * Supports both background-image (div) and src (img)
 */
function loadServerIconByServerId(element, serverId, cacheBust = null) {
    if (!element || !serverId) return;

    const iconUrl = getServerIconUrl(serverId, cacheBust);
    if (!iconUrl) return;

    const isImg = element.tagName.toLowerCase() === 'img';

    const img = new Image();
    img.crossOrigin = 'anonymous'; // Enable CORS to prevent OpaqueResponseBlocking
    img.onload = () => {
        if (isImg) {
            element.src = iconUrl;
        } else {
            element.style.backgroundImage = `url(${iconUrl})`;
            element.style.backgroundSize = 'cover';
            element.style.backgroundPosition = 'center';
            element.textContent = '';
        }
    };
    img.src = iconUrl;
}

/**
 * Show the transcript export modal for a channel.
 */
function showTranscriptExportModal(channelId) {
    const modal = document.getElementById('export-transcript-modal');
    if (!modal) return;

    // Reset UI
    document.getElementById('export-progress')?.classList.add('hidden');
    document.getElementById('export-error')?.classList.add('hidden');
    document.getElementById('export-success')?.classList.add('hidden');
    document.getElementById('export-modal-actions')?.classList.remove('hidden');
    document.getElementById('export-format').value = 'html';
    document.getElementById('export-from-date').value = '';
    document.getElementById('export-to-date').value = '';

    // Set up submit handler
    const submitBtn = document.getElementById('export-submit-btn');
    const newBtn = submitBtn.cloneNode(true);
    submitBtn.parentNode.replaceChild(newBtn, submitBtn);
    newBtn.addEventListener('click', async () => {
        const format = document.getElementById('export-format').value;
        const fromDate = document.getElementById('export-from-date').value || null;
        const toDate = document.getElementById('export-to-date').value || null;

        document.getElementById('export-progress').classList.remove('hidden');
        document.getElementById('export-error').classList.add('hidden');
        document.getElementById('export-success').classList.add('hidden');
        document.getElementById('export-modal-actions').classList.add('hidden');

        try {
            const params = { format };
            if (fromDate) params.from_date = new Date(fromDate).toISOString();
            if (toDate) params.to_date = new Date(toDate + 'T23:59:59').toISOString();

            const result = await PlexiAPI.requestTranscriptExport(channelId, params);
            if (result.error) {
                document.getElementById('export-error').textContent = result.error.message || 'Export failed';
                document.getElementById('export-error').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');
                document.getElementById('export-modal-actions').classList.remove('hidden');
                return;
            }

            if (result.status === 'ready' && result.file_url) {
                const downloadLink = document.getElementById('export-download-link');
                downloadLink.href = PlexiAPI.baseUrl + result.file_url;
                downloadLink.textContent = `Download (${result.message_count} messages)`;
                document.getElementById('export-success').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');

                // Surface a structured manifest of any artifact messages so the
                // export includes their type/title/recorded/transcript metadata.
                if (typeof ArtifactsPane !== 'undefined' && ArtifactsPane.serializeArtifactMessages) {
                    const channelMessages = (window.AppState?.messages && AppState.messages[channelId]) || [];
                    const artifactEntries = ArtifactsPane.serializeArtifactMessages(channelMessages);
                    const manifestEl = document.getElementById('export-artifact-manifest');
                    if (manifestEl) {
                        if (artifactEntries.length > 0) {
                            manifestEl.classList.remove('hidden');
                            manifestEl.textContent =
                                `${artifactEntries.length} artifact ${artifactEntries.length === 1 ? 'entry' : 'entries'} included (voice, whiteboard, upload, transcript).`;
                        } else {
                            manifestEl.classList.add('hidden');
                        }
                    }
                }
            } else if (result.status === 'failed') {
                document.getElementById('export-error').textContent = result.error || 'Export generation failed';
                document.getElementById('export-error').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');
                document.getElementById('export-modal-actions').classList.remove('hidden');
            }
        } catch (err) {
            let message = err && err.message ? err.message : 'Export failed';
            // Distinguish an aborted/timeout request from other errors
            if (err && (err.name === 'AbortError' || message.toLowerCase().includes('abort'))) {
                message = 'Export timed out. Try a smaller date range or fewer messages and retry.';
            }
            document.getElementById('export-error').textContent = message;
            document.getElementById('export-error').classList.remove('hidden');
            document.getElementById('export-progress').classList.add('hidden');
            document.getElementById('export-modal-actions').classList.remove('hidden');
        }
    });

    openModal('export-transcript-modal');
}

Object.assign(window, {
    showToast,
    openModal,
    closeModal,
    closeAllModals,
    setupModalCloseHandlers,
    showForceUsernameChangeModal,
    showAccountSuspendedModal,
    showRateLimitModal,
    showTranscriptExportModal,
    loadServerCapabilities,
    formatTimestamp,
    renderMarkdown,
    renderAvatar,
    getAvatarColor,
    refreshAvatarCache,
    renderProfileAvatar,
    loadAvatarByUserId,
    applyTheme,
    applyAccentColor,
    applyLayoutMode,
    loadSavedTheme,
    loadCloudSettings,
    syncSettingToCloud,
    loadServerIconByServerId,
    ContextMenu,
    renderLoadingBlock,
    renderSpinner,
    renderInlineLoading,
    renderMenuLoading,
    showElementLoading,
    hideElementLoading,
    renderSkeletonChannels,
    renderSkeletonMessages,
    renderSkeletonMembers,
    renderSkeletonUserPanel,
});

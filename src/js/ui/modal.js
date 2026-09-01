import { escapeCssSelector } from './sanitize.js';

/**
 * Open a modal by ID
 * @param {string} modalId - Modal ID
 */
export function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('hidden');
        const firstInput = modal.querySelector('input:not([type="hidden"])');
        if (firstInput) firstInput.focus();
    }
}

/**
 * Close a modal by ID
 * @param {string} modalId - Modal ID
 */
export function closeModal(modalId) {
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

/**
 * Close all open modals
 */
export function closeAllModals() {
    document.querySelectorAll('.modal[id]').forEach((modal) => window.closeModal(modal.id));
}

/**
 * Set up modal close handlers
 */
export function setupModalCloseHandlers() {
    if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
    document.documentElement.dataset.modalCloseHandlersBound = 'true';
    document.querySelectorAll('.modal').forEach(modal => {
        const overlay = modal.querySelector('.modal-overlay');
        if (overlay) {
            overlay.addEventListener('click', () => {
                if (modal.dataset.persistent !== 'true') {
                    window.closeModal(modal.id);
                }
            });
        }

        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (modal.dataset.persistent !== 'true') {
                    window.closeModal(modal.id);
                }
            });
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal:not(.hidden)').forEach(modal => {
                if (modal.dataset.persistent !== 'true') {
                    window.closeModal(modal.id);
                }
            });
        }
    });
}

/**
 * Show force username change modal
 */
export function showForceUsernameChangeModal() {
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
                const result = await PlexiAPI.updateMe({ username: newUsername });

                if (result.error) {
                    throw new Error(result.error.message);
                }

                window.location.reload();
            } catch (err) {
                errorDiv.textContent = err.message || 'Failed to update username';
                submitBtn.disabled = false;
                submitBtn.textContent = 'Update Username';
            }
        };

        submitBtn.addEventListener('click', submit);
        modal.querySelector('#btn-logout-forced-username')?.addEventListener('click', async () => {
            await PlexiAPI.logout();
            window.location.replace('/login?force_logout=1');
        });
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') submit();
        });
    }

    modal.classList.remove('hidden');
}

let _rateLimitModalLastShown = 0;

/**
 * Show rate limit modal
 * @param {Object} [info={}] - Rate limit info
 * @param {string} [info.endpoint] - Endpoint
 * @param {string} [info.bucket] - Bucket
 * @param {number} [info.retryAfter] - Retry after seconds
 * @param {number} [info.remaining] - Remaining requests
 * @param {number} [info.reset] - Reset timestamp
 */
export function showRateLimitModal(info = {}) {
    const modalId = 'rate-limit-modal';
    const now = Date.now();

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

/**
 * Show account suspended modal
 * @param {string} [reason='Your account has been suspended by an administrator.'] - Suspension reason
 */
export function showAccountSuspendedModal(reason = 'Your account has been suspended by an administrator.') {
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
        modal.querySelector('#btn-logout-suspended')?.addEventListener('click', async () => {
            await PlexiAPI.logout();
            window.location.replace('/login?force_logout=1');
        });
    }

    document.getElementById('suspension-reason').textContent = reason;

    modal.classList.remove('hidden');
}

/**
 * Show the AutoMod audit-log modal for a violation.
 * Triggered from the admin-only "View audit log" link on an AutoMod-removed
 * message tombstone.
 * @param {string|number} violationId - AutoMod violation id
 */
export async function showAutoModAuditModal(violationId) {
    const serverId = AppState.currentServer?.id;
    if (!serverId) {
        return;
    }

    const modalId = 'automod-audit-modal';
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'modal';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <div class="modal-header">
                <h2>AutoMod Audit</h2>
                <button class="close-btn" data-close>&times;</button>
            </div>
            <div class="modal-body">
                <div id="automod-audit-loading" class="text-center" style="padding: 1.5rem;">Loading violation details...</div>
                <div id="automod-audit-details" class="automod-audit-details" style="display:none;"></div>
                <div id="automod-audit-error" class="error-message" style="display:none;"></div>
            </div>
            <div class="modal-actions">
                <button class="btn btn-secondary" data-close>Close</button>
            </div>
        </div>
    `;

    const close = () => modal.classList.add('hidden');
    modal.querySelector('.modal-overlay')?.addEventListener('click', close);
    modal.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));
    modal.classList.remove('hidden');

    const loading = modal.querySelector('#automod-audit-loading');
    const details = modal.querySelector('#automod-audit-details');
    const error = modal.querySelector('#automod-audit-error');

    try {
        const result = await PlexiAPI.getServerAutomodViolation(serverId, violationId);
        if (result.error) {
            throw new Error(result.error.message || 'Failed to load violation');
        }
        const v = result.data;

        const actions = (v.actions_taken || []).join(', ') || 'None';
        const severity = v.severity || 'unknown';
        const ruleType = v.rule_type || 'unknown';
        const matched = v.matched_content || '(none)';
        const rate = v.metadata && v.metadata.rate_tracking ? v.metadata.rate_tracking : null;
        const rateHtml = rate
            ? `<div class="audit-row"><dt>Violations (window)</dt><dd>${window.escapeHtml(String(rate.count))} / ${window.escapeHtml(String(rate.max_violations_before_action))}</dd></div>`
            : '';

        details.innerHTML = `
            <dl class="automod-audit-list">
                <div class="audit-row"><dt>Violation ID</dt><dd>${window.escapeHtml(String(v.id))}</dd></div>
                <div class="audit-row"><dt>Rule</dt><dd>${window.escapeHtml(String(ruleType))}</dd></div>
                <div class="audit-row"><dt>Severity</dt><dd>${window.escapeHtml(String(severity))}</dd></div>
                <div class="audit-row"><dt>Matched content</dt><dd class="audit-matched">${window.escapeHtml(String(matched))}</dd></div>
                <div class="audit-row"><dt>Actions taken</dt><dd>${window.escapeHtml(String(actions))}</dd></div>
                <div class="audit-row"><dt>User ID</dt><dd>${window.escapeHtml(String(v.user_id))}</dd></div>
                <div class="audit-row"><dt>Channel ID</dt><dd>${window.escapeHtml(String(v.channel_id))}</dd></div>
                ${rateHtml}
                <div class="audit-row"><dt>Recorded</dt><dd>${formatTimestamp(v.created_at)}</dd></div>
            </dl>
        `;
        loading.style.display = 'none';
        details.style.display = 'block';
    } catch (err) {
        loading.style.display = 'none';
        error.style.display = 'block';
        error.textContent = err.message || 'Failed to load violation details';
    }
}

window.openModal = openModal;
window.closeModal = closeModal;
window.closeAllModals = closeAllModals;
window.setupModalCloseHandlers = setupModalCloseHandlers;
window.escapeCssSelector = escapeCssSelector;
window.showForceUsernameChangeModal = showForceUsernameChangeModal;
window.showRateLimitModal = showRateLimitModal;
window.showAccountSuspendedModal = showAccountSuspendedModal;
window.showAutoModAuditModal = showAutoModAuditModal;
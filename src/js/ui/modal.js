import { escapeCssSelector, escapeHtml } from './sanitize.js';
import { parseRetryAfterSeconds, formatCountdown, remainingSeconds } from '../cooldown-feedback.js';
import { flagFieldError, clearFieldError, clearFieldErrorOn } from '../app/form-field-errors.js';

// Elements that can receive keyboard focus, used by the Tab trap below.
const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Open modals, oldest first. Escape and the Tab trap act on the LAST entry
 * only. This did not exist before: every modal was found by querying the DOM,
 * so the handler could not tell which one the user was actually looking at.
 */
const modalStack = [];

function getFocusable(modal) {
    return Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
        if (el.disabled) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        // offsetParent is null for display:none subtrees, which is how a
        // hidden tab panel or a collapsed section inside the modal looks.
        return el.offsetParent !== null || el === document.activeElement;
    });
}

/**
 * Make everything behind the topmost modal inert so Tab cannot walk out of the
 * dialog into the app. Only applied when the modal is a direct child of
 * <body>; for a dialog nested in some other container we do not know which
 * siblings are safe to disable, so we leave the DOM alone and rely on the Tab
 * trap alone.
 */
function syncInertState() {
    document.querySelectorAll('[data-modal-inerted]').forEach((el) => {
        if (el.getAttribute('data-modal-prior-inert') !== '1') el.removeAttribute('inert');
        const priorAriaHidden = el.getAttribute('data-modal-prior-aria-hidden');
        if (priorAriaHidden === null || priorAriaHidden === '') el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', priorAriaHidden);
        el.removeAttribute('data-modal-prior-inert');
        el.removeAttribute('data-modal-prior-aria-hidden');
        el.removeAttribute('data-modal-inerted');
    });
    const top = modalStack[modalStack.length - 1];
    if (!top || top.parentElement !== document.body) return;
    Array.from(document.body.children).forEach((el) => {
        if (el === top) return;
        // Remember what was already inert (a dialog from ui/dialog.js may be
        // open underneath): restoring must not un-hide the page while that
        // lower layer still owns it.
        el.setAttribute('data-modal-prior-inert', el.hasAttribute('inert') ? '1' : '0');
        el.setAttribute('data-modal-prior-aria-hidden', el.getAttribute('aria-hidden') ?? '');
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
        el.setAttribute('data-modal-inerted', '');
    });
}

/**
 * Stamp the state classes the always-loaded modal CSS keys on, derived
 * from the modal's own markup: `modal-content-has-body` on frames that
 * contain a `.modal-body` (modals.css makes only that body scroll) and
 * `modal-header-has-close` on headers carrying a close control
 * (buttons.css drops the theme-next rule under such headers). Static
 * markup and JS templates stamp the same classes where they build the
 * nodes; this re-sync on open covers dialogs built after first paint.
 * Replaces descendant :has() scans over every modal frame/header.
 * @param {Element} modal
 */
export function stampModalChrome(modal) {
    if (!modal?.querySelectorAll) return;
    modal.querySelectorAll('.modal-content').forEach((content) => {
        content.classList.toggle(
            'modal-content-has-body',
            !!content.querySelector?.('.modal-body'),
        );
    });
    modal.querySelectorAll('.modal-header').forEach((header) => {
        header.classList.toggle(
            'modal-header-has-close',
            !!header.querySelector?.('.close-btn, .icon-btn, .modal-close'),
        );
    });
}

/**
 * Sweep field-level validation state left on a retained dialog by a refused
 * submit. flagFieldError() marks the control aria-invalid, links the error node
 * through aria-describedby and installs a correction listener; closeModal()
 * resets the form and clears the visible copy but none of that, so reopening
 * the dialog announced the previous attempt's failure against an empty error
 * region. Only links to error nodes inside this dialog are dropped -- static
 * hints that share aria-describedby are preserved.
 * @param {Element} modal
 */
function clearRetainedFieldErrors(modal) {
    const errorIds = new Set();
    // Register error nodes by contract, not just by the shared class:
    // flagFieldError() marks whatever node it is given as role=alert, and
    // dialogs that build their error nodes dynamically (or use a local class
    // such as .field-error) are not in the markup the first open swept. A
    // described-by target announced as an alert is field-error state; static
    // hints carry no alert role and stay untouched.
    modal
        .querySelectorAll('.error-message[id], [id][role="alert"]')
        .forEach((error) => errorIds.add(error.id));
    if (errorIds.size === 0) return;
    // Only fields a refused submit actually flagged carry stale state. A
    // never-flagged field keeps its static aria-describedby link to the
    // dialog's error region (role-name links role-error at all times), so
    // sweeping every described-by control stripped the association before
    // the form was even submitted.
    modal.querySelectorAll('[aria-invalid="true"]').forEach((field) => {
        const describedBy = (field.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter(Boolean);
        describedBy.forEach((id) => {
            if (errorIds.has(id)) clearFieldErrorOn(field, id);
        });
    });
}

/**
 * Open a modal by ID
 * @param {string} modalId - Modal ID
 */
export function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        stampModalChrome(modal);
        // Dialogs built after DOM ready (the role form, prompts) own fresh
        // .form-group markup, so re-run the required-label stamping on the
        // content that is about to show. The helper ships in the early
        // theme-init.js classic script; optional so unit tests and documents
        // without that bootstrap keep working.
        globalThis.window?.PlexiTheme?.markRequiredFormGroups?.(modal);
        clearRetainedFieldErrors(modal);
        // Remember where focus came from so closeModal can put it back. Without
        // this, closing a dialog dropped focus to <body> and keyboard users
        // had to tab from the top of the document to recover their place.
        if (!modalStack.includes(modal)) {
            modal._previouslyFocused = document.activeElement;
            modalStack.push(modal);
        }
        modal.classList.remove('hidden');
        if (!modal.hasAttribute('role')) modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        // A modal is a dialog and must expose a non-empty accessible name.
        // Static modals and the persistent dialogs built below carry only a
        // visible heading, so link that heading up (or fall back to a label
        // derived from the id) rather than announcing an unnamed dialog.
        if (!modal.hasAttribute('aria-label') && !modal.hasAttribute('aria-labelledby')) {
            const heading = modal.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
            if (heading) {
                if (!heading.id) heading.id = `${modalId}-title`;
                modal.setAttribute('aria-labelledby', heading.id);
            } else {
                modal.setAttribute('aria-label', modalId.replace(/[-_]/g, ' ').trim() || 'Dialog');
            }
        }
        if (!modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
        syncInertState();
        // Prefer the first genuinely focusable control. The old code looked
        // only for `input:not([type="hidden"])`, so a dialog whose first
        // control was a button or a select started with nothing focused.
        const focusables = getFocusable(modal);
        if (focusables.length > 0) {
            focusables[0].focus();
        } else {
            modal.focus();
        }
    }
}

/**
 * Close a modal by ID
 * @param {string} modalId - Modal ID
 */
export function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    // A dialog can opt into a veto (e.g. the Edit Profile unsaved-draft
    // warning). Ask it here so every dismissal path -- local buttons, the
    // shared Escape/overlay handlers and programmatic closes -- is covered.
    // Fails closed if the hook throws, so typed text is never lost silently.
    if (modal && typeof modal._mayClose === 'function') {
        let mayClose;
        try {
            mayClose = modal._mayClose() === true;
        } catch {
            mayClose = false;
        }
        if (!mayClose) return;
    }
    if (modal) {
        const wasTracked = modalStack.indexOf(modal) !== -1;
        modal.classList.add('hidden');
        const form = modal.querySelector('form');
        if (form) form.reset();
        const errors = modal.querySelectorAll('.error-message');
        errors.forEach(e => e.textContent = '');
        if (modalId === 'create-channel-modal' && typeof window.resetCreateChannelModal === 'function') {
            window.resetCreateChannelModal();
        }
        if (wasTracked) {
            modalStack.splice(modalStack.indexOf(modal), 1);
            syncInertState();
            const previous = modal._previouslyFocused;
            if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
                previous.focus();
            }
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
        // Stamp static frames/headers once at boot so modals shown by
        // direct class toggles (not openModal) carry the state classes.
        stampModalChrome(modal);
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
            // Close ONLY the topmost dismissible modal. This used to loop over
            // every `.modal:not(.hidden)` and close all of them, so one Escape
            // press discarded a whole stack of stacked dialogs and left the
            // user on the page with no idea which one they had been in.
            const top = modalStack[modalStack.length - 1];
            if (top) {
                // A persistent modal (forced username change, account
                // suspended) is a hard stop: nothing beneath it may be closed
                // while it is on screen.
                if (top.dataset.persistent === 'true') return;
                window.closeModal(top.id);
            }
        }
    });

    // Keep Tab inside the topmost modal. Without this, Tab walked straight out
    // of an open dialog and into the app behind it, which made the two
    // `data-persistent` modals escapable by keyboard despite refusing Escape.
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;
        const top = modalStack[modalStack.length - 1];
        if (!top) return;
        // A higher layer (for example a dialog from ui/dialog.js) inerted this
        // modal and owns keyboard interaction now. Trapping here would swallow
        // Tab and try to focus a control inside the inert subtree, stranding
        // keyboard users inside the dialog on top.
        if (top.hasAttribute('inert') || top.getAttribute('aria-hidden') === 'true') return;
        const focusables = getFocusable(top);
        if (focusables.length === 0) {
            e.preventDefault();
            top.focus();
            return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const insideModal = active && top.contains(active);
        if (e.shiftKey) {
            if (!insideModal || active === first) {
                e.preventDefault();
                last.focus();
            }
        } else if (!insideModal || active === last) {
            e.preventDefault();
            first.focus();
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
            <div class="modal-content modal-warning modal-content-has-body">
                <div class="modal-header">
                    <h2>Username Change Required</h2>
                </div>
                <div class="modal-body">
                    <p>Your username has been flagged for a change (likely due to policy violation). Please choose a new username to continue.</p>
                    <div class="form-group">
                        <label for="new-forced-username">New Username</label>
                        <input type="text" id="new-forced-username" class="form-control" placeholder="Enter new username" autocomplete="username">
                        <div id="forced-username-error" class="error-message" role="alert" aria-live="assertive"></div>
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
                flagFieldError(input.id, errorDiv.id, 'Username is required');
                return;
            }

            clearFieldError(input.id, errorDiv.id);
            submitBtn.disabled = true;
            submitBtn.textContent = 'Updating...';

            try {
                const result = await PlexiAPI.updateMe({ username: newUsername });

                if (result.error) {
                    throw new Error(result.error.message);
                }

                window.location.reload();
            } catch (err) {
                flagFieldError(input.id, errorDiv.id, err.message || 'Failed to update username');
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

    // This is a persistent, forced dialog, so Escape must not dismiss it.
    // Routing it through openModal still moves focus into the dialog and traps
    // Tab inside it: a keyboard user cannot be stranded behind the overlay.
    openModal(modalId);
}

let _rateLimitModalLastShown = 0;
let _rateLimitCountdownTimer = null;
// Absolute end of the cooldown. The visible counter is derived from this on
// every tick so a throttled/delayed interval catches up instead of drifting.
let _rateLimitDeadline = 0;

// One ticker at a time. The dialog can be dismissed via the shared modal
// stack (Escape / closeModal) as well as its own buttons, so every tick also
// checks visibility instead of relying on a single close path to stop us.
function stopRateLimitCountdown() {
    if (_rateLimitCountdownTimer !== null) {
        clearInterval(_rateLimitCountdownTimer);
        _rateLimitCountdownTimer = null;
    }
}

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
    let cooldownSeconds = parseRetryAfterSeconds(info.retryAfter);
    if (reset != null && !isNaN(parseInt(reset, 10))) {
        const resetTs = parseInt(reset, 10) * 1000;
        const diff = Math.max(0, Math.round((resetTs - Date.now()) / 1000));
        resetText = `${diff}s`;
        if (cooldownSeconds == null) cooldownSeconds = parseRetryAfterSeconds(diff);
    }
    if (cooldownSeconds == null) cooldownSeconds = 0;
    _rateLimitDeadline = Date.now() + cooldownSeconds * 1000;

    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'modal';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content modal-warning modal-content-has-body">
            <div class="modal-header modal-header-has-close">
                <h2>Woah there, slow down</h2>
                <button class="close-btn" data-close aria-label="Close rate limit dialog" title="Close rate limit dialog">&times;</button>
            </div>
            <div class="modal-body">
                <p>You're sending requests a little too quickly, so the server is rate limiting you. We'll automatically back off and retry shortly.</p>
                <p class="rate-limit-countdown" id="rate-limit-countdown" role="timer" aria-live="off">Try again in ${escapeHtml(formatCountdown(cooldownSeconds))}</p>
                <dl class="rate-limit-details">
                    <div><dt>Type</dt><dd>${escapeHtml(endpoint)}</dd></div>
                    <div><dt>Bucket</dt><dd>${escapeHtml(bucket)}</dd></div>
                    <div><dt>Retry after</dt><dd>${escapeHtml(retryAfter != null ? retryAfter + 's' : 'n/a')}</dd></div>
                    <div><dt>Remaining</dt><dd>${escapeHtml(String(remaining))}</dd></div>
                    <div><dt>Resets in</dt><dd>${escapeHtml(resetText)}</dd></div>
                </dl>
            </div>
            <div class="modal-actions">
                <button class="btn btn-primary" data-close>Got it</button>
            </div>
        </div>
    `;

    const close = () => {
        stopRateLimitCountdown();
        closeModal(modalId);
    };
    modal.querySelector('.modal-overlay')?.addEventListener('click', close);
    modal.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));

    // Tick the cooldown label down so the user can see when it is safe to
    // retry, instead of reading a frozen "Retry after 5s". The interval stops
    // itself at zero and also whenever the dialog is no longer visible, which
    // covers the Escape / closeModal path that never calls `close` above.
    stopRateLimitCountdown();
    let countdownLeft = cooldownSeconds;
    const label = modal.querySelector('#rate-limit-countdown');
    if (label && countdownLeft > 0) {
        _rateLimitCountdownTimer = setInterval(() => {
            if (!modal.isConnected || modal.classList.contains('hidden')) {
                stopRateLimitCountdown();
                return;
            }
            countdownLeft = remainingSeconds(_rateLimitDeadline);
            label.textContent = countdownLeft === 0
                ? 'You can try again now.'
                : `Try again in ${formatCountdown(countdownLeft)}`;
            if (countdownLeft === 0) stopRateLimitCountdown();
        }, 1000);
    }

    openModal(modalId);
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
            <div class="modal-content modal-danger modal-content-has-body">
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

    // As with the forced-username dialog this is a hard stop: Escape is
    // refused by setupModalCloseHandlers because of data-persistent, but the
    // shared stack still traps Tab and moves focus to the Logout control.
    openModal(modalId);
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
        <div class="modal-content modal-content-has-body">
            <div class="modal-header modal-header-has-close">
                <h2>AutoMod Audit</h2>
                <button class="close-btn" data-close aria-label="Close AutoMod audit dialog" title="Close AutoMod audit dialog">&times;</button>
            </div>
            <div class="modal-body">
                <div id="automod-audit-loading" class="text-center" style="padding: 1.5rem;">Loading violation details...</div>
                <div id="automod-audit-details" class="automod-audit-details" style="display:none;"></div>
                <div id="automod-audit-error" class="error-message" style="display:none;" role="alert" aria-live="assertive"></div>
            </div>
            <div class="modal-actions">
                <button class="btn btn-secondary" data-close>Close</button>
            </div>
        </div>
    `;

    // Use the shared modal stack so this dialog is Escape-dismissible and
    // traps/restores focus like the other non-persistent modals. It used to
    // toggle `.hidden` directly, leaving focus wherever it was when opened.
    const close = () => closeModal(modalId);
    modal.querySelector('.modal-overlay')?.addEventListener('click', close);
    modal.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));
    openModal(modalId);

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
            ? `<div class="audit-row"><dt>Violations (window)</dt><dd>${escapeHtml(String(rate.count))} / ${escapeHtml(String(rate.max_violations_before_action))}</dd></div>`
            : '';

        details.innerHTML = `
            <dl class="automod-audit-list">
                <div class="audit-row"><dt>Violation ID</dt><dd>${escapeHtml(String(v.id))}</dd></div>
                <div class="audit-row"><dt>Rule</dt><dd>${escapeHtml(String(ruleType))}</dd></div>
                <div class="audit-row"><dt>Severity</dt><dd>${escapeHtml(String(severity))}</dd></div>
                <div class="audit-row"><dt>Matched content</dt><dd class="audit-matched">${escapeHtml(String(matched))}</dd></div>
                <div class="audit-row"><dt>Actions taken</dt><dd>${escapeHtml(String(actions))}</dd></div>
                <div class="audit-row"><dt>User ID</dt><dd>${escapeHtml(String(v.user_id))}</dd></div>
                <div class="audit-row"><dt>Channel ID</dt><dd>${escapeHtml(String(v.channel_id))}</dd></div>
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

if (typeof window !== 'undefined') {
    window.openModal = openModal;
    window.closeModal = closeModal;
    window.closeAllModals = closeAllModals;
    window.setupModalCloseHandlers = setupModalCloseHandlers;
    window.escapeCssSelector = escapeCssSelector;
    window.showForceUsernameChangeModal = showForceUsernameChangeModal;
    window.showRateLimitModal = showRateLimitModal;
    window.showAccountSuspendedModal = showAccountSuspendedModal;
    window.showAutoModAuditModal = showAutoModAuditModal;
}
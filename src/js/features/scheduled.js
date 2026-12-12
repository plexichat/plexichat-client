import { formatTimestamp } from './utils.js';
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';
import { openModal, closeModal } from '../ui/modal.js';
// Windowed rendering for the server-controlled scheduled-message list. A
// channel can accumulate an arbitrary number of scheduled messages; mounting
// one row (and one listener) per entry made opening the modal a DOM/CPU DoS.
// Exposes window.BoundedList, which caps mounted rows regardless of length.
import '../ui/bounded-list.js';

// Scheduled message ids and bodies are server-controlled and are interpolated
// into the innerHTML template below. Use the statically imported escapers,
// never the mutable `window.escapeHtml` / `window.escapeAttribute` bridges:
// clobbering them with identity functions allows attribute breakout from
// data-scheduled-id and injection of arbitrary markup from the message body.

/**
 * Monotonic claim counter for the shared scheduled-messages modal. Module-scoped
 * so it survives reopening the modal and same-tab channel / account switches.
 * A local request number — never cached user data — so it stays clean across
 * accounts and adds no new UI strings.
 */
let scheduledLoadGeneration = 0;

/**
 * Server-side bounds from ScheduledMessageService (MIN/MAX_SCHEDULE_AHEAD_MS).
 * Kept in sync here so the form rejects bad times with a clear message instead
 * of letting the request fail with a generic server error.
 */
export const MIN_SCHEDULE_AHEAD_MS = 60_000; // 1 minute
export const MAX_SCHEDULE_AHEAD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * The `min` on a date input must be the LOCAL calendar date. `toISOString()`
 * returns the UTC date, which is "tomorrow" for users west of UTC in the
 * evening (and "yesterday" for users east of UTC early in the morning), so
 * using it let users pick a past local day or blocked a still-valid one.
 */
export function localDateInputValue(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/** Human-readable name of the browser's local zone for the scheduling hint. */
export function localTimeZoneLabel() {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && typeof zone === 'string'
        ? zone.replace(/_/g, ' ')
        : 'your device time zone';
}

/** Visible label for a non-cancellable row's stored status. */
export function scheduledStatusLabel(status) {
    const known = {
        sent: 'Sent',
        dispatched: 'Sent',
        cancelled: 'Cancelled',
        failed: 'Failed',
        scheduled: 'Scheduled',
    };
    return known[status] || status.charAt(0).toUpperCase() + status.slice(1);
}

export async function showScheduledMessagesModal() {
    const channelId = AppState.currentChannel?.id;
    const accountId = String(AppState.currentUser?.id ?? '');
    const generation = (scheduledLoadGeneration += 1);
    // A late response for a channel/account the user has already left must not
    // (re)open the shared modal with stale rows. Require the newest request and
    // the still-active channel and account before painting.
    const isCurrent = () =>
        generation === scheduledLoadGeneration
        && channelId === AppState.currentChannel?.id
        && accountId === String(AppState.currentUser?.id ?? '');
    const result = await PlexiAPI.listScheduledMessages(channelId);
    if (!isCurrent()) return;
    if (result.error) {
        window.showToast('Failed to load scheduled messages: ' + result.error.message, 'error');
        return;
    }

    const messages = result.scheduled_messages || result || [];
    let modal = document.getElementById('scheduled-messages-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'scheduled-messages-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="scheduled-messages-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="scheduled-messages-modal-title"><i class="ph ph-clock"></i> Scheduled Messages</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <button class="btn btn-primary btn-sm" id="create-scheduled-msg-btn" style="margin-bottom:12px;">+ Schedule a Message</button>
                    <div class="scheduled-timezone-hint" style="margin:-4px 0 12px;color:var(--text-muted);font-size:var(--text-xs);">Times are entered and shown in your local time zone (${escapeHtml(localTimeZoneLabel())}).</div>
                    <div id="scheduled-messages-list" class="feature-list" aria-live="polite" tabindex="0" role="region" aria-label="Scheduled messages"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // The dialog is routed through the shared openModal/closeModal stack,
        // which captures/restores the opener and owns Escape and Tab
        // containment. `_focusFirst` stays as a small local helper so focus
        // lands on a real control (not the modal wrapper) on every open.
        const FOCUSABLE_SELECTOR = [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled]):not([type="hidden"])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
        ].join(', ');
        modal._focusFirst = () => {
            const target = Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).find(
                (el) => !el.disabled
                    && el.getAttribute('aria-hidden') !== 'true'
                    && !el.closest('[hidden]')
                    && !el.closest('[aria-hidden="true"]'),
            ) || modal;
            if (typeof target.focus === 'function') target.focus();
        };
        const close = () => closeModal('scheduled-messages-modal');
        modal._close = close;

        // Escape is the standard dismissal key for a role="dialog". Once
        // setupModalCloseHandlers() has run (the normal app path), the central
        // listener owns Escape for the topmost stacked dialog, so defer to it.
        // This local listener remains active only for hosts/tests that open the
        // dialog without the central handlers, keeping Escape dismissal there.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            close();
        });

        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
        modal.querySelector('#create-scheduled-msg-btn').addEventListener('click', () => {
            showCreateScheduledMessageForm();
        });
    }

    const list = modal.querySelector('#scheduled-messages-list');
    if (messages.length === 0) {
        window.BoundedList.dispose(list);
        list.innerHTML = '<div class="feature-empty">No scheduled messages. Click the button above to schedule one.</div>';
    } else {
        // Only a bounded window of rows is mounted. The row markup is exactly
        // the old full-render template (same static escapers, same attributes),
        // so the XSS guards and visible content are unchanged; only the number
        // of mounted nodes is capped.
        window.BoundedList.render(list, messages, {
            getKey: (msg, index) => `scheduled:${index}:${String(msg?.id ?? '')}`,
            createItem: (msg) => {
                // The server only cancels rows still in `pending`. Showing a
                // cancel button on a sent/cancelled/failed row produced a
                // guaranteed "Failed to cancel" toast. Treat a missing status
                // as pending for older servers, and render a plain status
                // label instead of an action for everything else.
                const status = String(msg.status || 'pending').toLowerCase();
                const action = status === 'pending'
                    ? `<button class="icon-btn feature-item-remove" data-scheduled-id="${escapeAttribute(msg.id)}" title="Cancel scheduled message" aria-label="Cancel scheduled message">&times;</button>`
                    : `<span class="feature-item-status" title="Cannot cancel a ${escapeAttribute(status)} message">${escapeHtml(scheduledStatusLabel(status))}</span>`;
                const template = document.createElement('template');
                template.innerHTML = `
            <div class="feature-list-item" data-scheduled-id="${escapeAttribute(msg.id)}">
                <div class="feature-item-icon"><i class="ph ph-clock"></i></div>
                <div class="feature-item-content">
                    <div class="feature-item-title">${escapeHtml((msg.content || '').substring(0, 80))}</div>
                    <div class="feature-item-meta">Scheduled for: ${formatTimestamp(msg.scheduled_at)}</div>
                </div>
                ${action}
            </div>
        `;
                return template.content.firstElementChild;
            },
        });

        // Delegate the cancel action from the stable container: rows are
        // swapped out as the window scrolls, so a listener per row would be
        // lost. The delegated handler keeps the original click behavior.
        if (!list.dataset.scheduledHandlerBound) {
            list.addEventListener('click', async (e) => {
                const removeBtn = e.target.closest('.feature-item-remove');
                if (!removeBtn) return;
                // Cancelling is an async round-trip. Collapse repeat clicks on
                // the same row while its DELETE is in flight, and expose a busy
                // state so the user gets feedback instead of a silent wait.
                if (removeBtn.disabled) return;
                e.stopPropagation();
                const id = removeBtn.dataset.scheduledId;
                removeBtn.disabled = true;
                removeBtn.setAttribute('aria-busy', 'true');
                try {
                    const res = await PlexiAPI.cancelScheduledMessage(id);
                    if (!res.error) {
                        const state = list.__boundedList;
                        const row = removeBtn.closest('.feature-list-item');
                        // The rebuild below detaches the clicked button. If it held
                        // focus, remember its slot so focus can land on a live
                        // control afterwards instead of falling to <body>.
                        const hadFocus = document.activeElement === removeBtn;
                        const slot = row
                            ? Array.prototype.indexOf.call(
                                list.querySelectorAll('.feature-list-item'), row,
                            )
                            : -1;
                        if (state) {
                            const idx = state.items.findIndex(
                                (msg) => String(msg?.id) === String(id),
                            );
                            if (idx !== -1) state.items.splice(idx, 1);
                            // Rebuild from the trimmed model so the mounted window
                            // and the spacers stay consistent after a removal.
                            window.BoundedList.render(list, state.items, state.options);
                        } else if (row) {
                            row.remove();
                        }
                        if (hadFocus) {
                            const rows = list.querySelectorAll('.feature-list-item');
                            const nextRow = rows[Math.min(Math.max(slot, 0), rows.length - 1)];
                            const nextBtn = nextRow && nextRow.querySelector('.feature-item-remove');
                            if (nextBtn) {
                                nextBtn.focus();
                            } else {
                                // No rows left: keep a focus stop in the modal so
                                // the keyboard user is not dumped on <body>.
                                if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                                list.focus();
                            }
                        }
                        window.showToast('Scheduled message cancelled', 'success');
                    } else {
                        window.showToast('Failed to cancel', 'error');
                    }
                } finally {
                    // A refused or throwing request must not leave the control
                    // permanently disabled. On success the row is already gone,
                    // so this only affects the detached node.
                    removeBtn.disabled = false;
                    removeBtn.removeAttribute('aria-busy');
                }
            });
            list.dataset.scheduledHandlerBound = 'true';
        }
    }

    openModal('scheduled-messages-modal');
    modal._focusFirst();
}

// Field-level feedback for the scheduling form. Validation failures used to
// surface only as toasts: the offending control was never identified in text,
// was not flagged aria-invalid, had no linked message and focus stayed on the
// Schedule button. Each failure now gets a visible inline error tied to its
// field (WCAG 3.3.1 / 3.3.2 / 4.1.3) while the toast is kept for parity.
const SCHED_FIELD_ERROR_CLASS = 'field-error';
const schedFieldErrorId = (inputId) => `${inputId}-error`;
const SCHED_FIELD_HANDLER = Symbol('pcxSchedFieldErrorHandler');
const SCHED_FIELD_IDS = ['sched-msg-content', 'sched-msg-date', 'sched-msg-time'];

function clearSchedFieldError(input) {
    if (!input || !input.id) return;
    const id = schedFieldErrorId(input.id);
    document.getElementById(id)?.remove();
    input.removeAttribute('aria-invalid');
    const kept = (input.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((token) => token && token !== id);
    if (kept.length) input.setAttribute('aria-describedby', kept.join(' '));
    else input.removeAttribute('aria-describedby');
    const handler = input[SCHED_FIELD_HANDLER];
    if (handler) {
        input.removeEventListener('input', handler);
        delete input[SCHED_FIELD_HANDLER];
    }
}

function clearSchedFieldErrors() {
    SCHED_FIELD_IDS.forEach((id) => clearSchedFieldError(document.getElementById(id)));
}

function showSchedFieldError(inputId, message, { focus = true } = {}) {
    const input = document.getElementById(inputId);
    if (!input) return;
    clearSchedFieldError(input);
    const id = schedFieldErrorId(inputId);
    let error = document.getElementById(id);
    if (!error) {
        error = document.createElement('small');
        error.id = id;
        error.className = SCHED_FIELD_ERROR_CLASS;
        error.setAttribute('role', 'alert');
        const group = input.closest('.form-group') || input.parentElement;
        if (group) group.appendChild(error);
        else if (input.parentNode) input.parentNode.insertBefore(error, input.nextSibling);
    }
    error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    const describedBy = (input.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter(Boolean);
    if (!describedBy.includes(id)) describedBy.push(id);
    input.setAttribute('aria-describedby', describedBy.join(' '));
    if (focus) input.focus();
    const onCorrection = () => {
        if (input.getAttribute('aria-invalid') === 'true') clearSchedFieldError(input);
    };
    input[SCHED_FIELD_HANDLER] = onCorrection;
    input.addEventListener('input', onCorrection);
}

export function showCreateScheduledMessageForm() {
    let form = document.getElementById('create-scheduled-form');
    if (form) form.remove();

    form = document.createElement('div');
    form.id = 'create-scheduled-form';
    form.className = 'feature-inline-form';
    form.innerHTML = `
        <div class="form-group">
            <label for="sched-msg-content">Message Content</label>
            <textarea id="sched-msg-content" class="form-input" rows="3" maxlength="4000" aria-label="Message content" placeholder="Type your message..."></textarea>
        </div>
        <div class="form-row">
            <div class="form-group col">
                <label for="sched-msg-date">Date</label>
                <input type="date" id="sched-msg-date" class="form-input" aria-label="Scheduled date" min="${localDateInputValue()}">
            </div>
            <div class="form-group col">
                <label for="sched-msg-time">Time</label>
                <input type="time" id="sched-msg-time" class="form-input" aria-label="Scheduled time">
            </div>
        </div>
        <div class="form-actions" style="margin-top:8px;">
            <button class="btn btn-secondary btn-sm" id="cancel-sched-btn">Cancel</button>
            <button class="btn btn-primary btn-sm" id="submit-sched-btn">Schedule</button>
        </div>
    `;

    const list = document.querySelector('#scheduled-messages-list');
    if (list) list.parentElement.insertBefore(form, list);

    const contentInput = form.querySelector('#sched-msg-content');
    const dateInput = form.querySelector('#sched-msg-date');
    const timeInput = form.querySelector('#sched-msg-time');

    // The form is revealed by clicking "+ Schedule a Message" inside the
    // Scheduled Messages dialog, but focus stayed on that trigger button.
    // Keyboard users had no way into the newly inserted form or its Cancel
    // control without a long Tab tour of the dialog. Land focus on the first
    // field as soon as the form opens.
    contentInput?.focus?.();

    form.querySelector('#cancel-sched-btn').addEventListener('click', () => form.remove());
    form.querySelector('#submit-sched-btn').addEventListener('click', async (e) => {
        const submitBtn = e.currentTarget;
        // Scheduling is an async round-trip. A rapid double-click used to POST
        // the message twice; fence repeat clicks and expose a busy state until
        // the request settles.
        if (submitBtn.disabled) return;

        clearSchedFieldErrors();

        const content = contentInput.value.trim();
        const dateVal = dateInput.value;
        const timeVal = timeInput.value;

        if (!content) {
            showSchedFieldError('sched-msg-content', 'Please enter a message');
            window.showToast('Please enter a message', 'error');
            return;
        }
        if (!dateVal || !timeVal) {
            const missing = [];
            if (!dateVal) missing.push(['sched-msg-date', 'Please select a date']);
            if (!timeVal) missing.push(['sched-msg-time', 'Please select a time']);
            missing.forEach(([id, msg], index) =>
                showSchedFieldError(id, msg, { focus: index === 0 }));
            window.showToast('Please select date and time', 'error');
            return;
        }

        // The route stores ``scheduled_at`` in epoch **milliseconds**; an
        // unparsable date yields NaN, and `NaN <= Date.now()` is false.
        const scheduledAt = new Date(`${dateVal}T${timeVal}`).getTime();
        if (!Number.isFinite(scheduledAt)) {
            showSchedFieldError('sched-msg-date', 'Please pick a valid date');
            showSchedFieldError('sched-msg-time', 'Please pick a valid time', { focus: false });
            window.showToast('Please pick a valid date and time', 'error');
            return;
        }
        // Match the server's window so an out-of-range time is identified on
        // the field instead of failing at the API with an opaque message.
        const now = Date.now();
        if (scheduledAt < now + MIN_SCHEDULE_AHEAD_MS) {
            showSchedFieldError('sched-msg-date', 'Choose a time at least 1 minute from now');
            showSchedFieldError('sched-msg-time', 'Choose a time at least 1 minute from now', { focus: false });
            window.showToast('Please choose a time at least 1 minute from now', 'error');
            return;
        }
        if (scheduledAt > now + MAX_SCHEDULE_AHEAD_MS) {
            showSchedFieldError('sched-msg-date', 'Scheduled messages can be set at most 7 days in advance');
            showSchedFieldError('sched-msg-time', 'Scheduled messages can be set at most 7 days in advance', { focus: false });
            window.showToast('Scheduled messages can be set at most 7 days in advance', 'error');
            return;
        }

        const channelId = AppState.currentChannel?.id;
        if (!channelId) { window.showToast('No channel selected', 'error'); return; }

        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        try {
            const result = await PlexiAPI.createScheduledMessage(channelId, content, scheduledAt);
            if (result.error) {
                window.showToast('Failed: ' + result.error.message, 'error');
            } else {
                window.showToast('Message scheduled!', 'success');
                form.remove();
                showScheduledMessagesModal();
            }
        } finally {
            // A failure must leave the form usable; on success the form is
            // already detached, so this only touches the stale node.
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
        }
    });
}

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
            <div class="modal-content modal-large" role="dialog" aria-modal="true" aria-labelledby="scheduled-messages-modal-title">
                <div class="modal-header">
                    <h2 id="scheduled-messages-modal-title"><i class="ph ph-clock"></i> Scheduled Messages</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <button class="btn btn-primary btn-sm" id="create-scheduled-msg-btn" style="margin-bottom:12px;">+ Schedule a Message</button>
                    <div class="scheduled-timezone-hint" style="margin:-4px 0 12px;color:var(--text-muted);font-size:var(--text-xs);">Times are entered and shown in your local time zone (${escapeHtml(localTimeZoneLabel())}).</div>
                    <div id="scheduled-messages-list" class="feature-list" aria-live="polite"></div>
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

export function showCreateScheduledMessageForm() {
    let form = document.getElementById('create-scheduled-form');
    if (form) form.remove();

    form = document.createElement('div');
    form.id = 'create-scheduled-form';
    form.className = 'feature-inline-form';
    form.innerHTML = `
        <div class="form-group">
            <label>Message Content</label>
            <textarea id="sched-msg-content" class="form-input" rows="3" maxlength="4000" aria-label="Message content" placeholder="Type your message..."></textarea>
        </div>
        <div class="form-row">
            <div class="form-group col">
                <label>Date</label>
                <input type="date" id="sched-msg-date" class="form-input" aria-label="Scheduled date" min="${localDateInputValue()}">
            </div>
            <div class="form-group col">
                <label>Time</label>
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

    form.querySelector('#cancel-sched-btn').addEventListener('click', () => form.remove());
    form.querySelector('#submit-sched-btn').addEventListener('click', async (e) => {
        const submitBtn = e.currentTarget;
        // Scheduling is an async round-trip. A rapid double-click used to POST
        // the message twice; fence repeat clicks and expose a busy state until
        // the request settles.
        if (submitBtn.disabled) return;

        const content = form.querySelector('#sched-msg-content').value.trim();
        const dateVal = form.querySelector('#sched-msg-date').value;
        const timeVal = form.querySelector('#sched-msg-time').value;

        if (!content) { window.showToast('Please enter a message', 'error'); return; }
        if (!dateVal || !timeVal) { window.showToast('Please select date and time', 'error'); return; }

        // The route stores ``scheduled_at`` in epoch **milliseconds**
        // (src/core/messaging/services/scheduled.py validates it against
        // now + MIN_SCHEDULE_AHEAD_MS, where now is ms). Dividing by 1000 here
        // sent seconds, so every schedule compared as 1970 and was rejected
        // with "Scheduled time must be at least 1 minute in the future".
        const scheduledAt = new Date(`${dateVal}T${timeVal}`).getTime();
        // An unparsable date yields NaN, and `NaN <= Date.now()` is false, so
        // the future check alone let it through and the request carried null.
        if (!Number.isFinite(scheduledAt)) { window.showToast('Please pick a valid date and time', 'error'); return; }
        // Match the server's window instead of accepting any future instant:
        // otherwise a time 30 seconds out (or 8 days out) passes this check and
        // fails at the API with an opaque "at least 1 minute in the future".
        const now = Date.now();
        if (scheduledAt < now + MIN_SCHEDULE_AHEAD_MS) {
            window.showToast('Please choose a time at least 1 minute from now', 'error'); return;
        }
        if (scheduledAt > now + MAX_SCHEDULE_AHEAD_MS) {
            window.showToast('Scheduled messages can be set at most 7 days in advance', 'error'); return;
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
import { formatTimestamp } from './utils.js';
import { openModal, closeModal } from '../ui/modal.js';
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';

// Reminder ids, channel names and message previews come from the API and are
// interpolated into the row template below. Escape with the statically
// imported helpers, not the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges, which would let a stored preview inject
// markup (same rationale as features/bookmarks.js).

export const REMINDER_PRESETS = ['one_hour', 'tomorrow', 'next_week'];

/**
 * Resolve a reminder preset to the ISO due instant sent to the server.
 *
 * `tomorrow` is 09:00 in the user's local timezone, converted to a UTC ISO
 * instant here: the server stores explicit instants as given, so computing
 * the local wall-clock target client-side is what makes the preset honour
 * the user's timezone instead of the server's.
 *
 * @param {string} preset - one_hour, tomorrow, or next_week
 * @param {Date} [now]
 * @returns {string|null} ISO-8601 instant, or null for an unknown preset
 */
export function dueAtForPreset(preset, now = new Date()) {
    const base = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(base.getTime())) return null;
    const due = new Date(base.getTime());
    switch (preset) {
        case 'one_hour':
            due.setHours(due.getHours() + 1);
            break;
        case 'tomorrow':
            due.setDate(due.getDate() + 1);
            due.setHours(9, 0, 0, 0);
            break;
        case 'next_week':
            due.setDate(due.getDate() + 7);
            break;
        default:
            return null;
    }
    return due.toISOString();
}

/**
 * Whether a reminder is due now. The server computes the same flag on list
 * responses; accept either representation so older payloads still mark due
 * rows after a reload.
 */
export function isReminderDue(reminder, now = Date.now()) {
    if (!reminder) return false;
    if (reminder.due === true) return true;
    const dueAt = reminder.due_at;
    if (typeof dueAt === 'number' && Number.isFinite(dueAt)) return dueAt <= now;
    if (dueAt != null && dueAt !== '') {
        const parsed = typeof dueAt === 'number' ? dueAt : Date.parse(String(dueAt));
        if (!Number.isNaN(parsed)) return parsed <= now;
    }
    if (reminder.due_at_iso) {
        const parsed = Date.parse(String(reminder.due_at_iso));
        if (!Number.isNaN(parsed)) return parsed <= now;
    }
    return false;
}

const EMPTY_REMINDERS_HTML = '<div class="feature-empty">No reminders yet. Right-click a message and choose Remind me.</div>';

export async function showRemindersModal() {
    let reminders;
    try {
        const result = await PlexiAPI.listReminders();
        if (result.error) {
            window.showToast('Failed to load reminders: ' + result.error.message, 'error');
            return;
        }
        reminders = result.reminders || result || [];
    } catch (err) {
        window.showToast('Failed to load reminders: ' + (err?.message || 'network error'), 'error');
        return;
    }

    let modal = document.getElementById('reminders-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'reminders-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="reminders-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="reminders-modal-title"><i class="ph ph-alarm"></i> Reminders</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="reminders-list" class="feature-list" aria-live="polite" tabindex="0" role="region" aria-label="Reminders"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('reminders-modal'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeModal('reminders-modal')));

        // Escape dismisses a role="dialog" (see features/bookmarks.js): once
        // the central modal handlers are bound they own Escape for the
        // topmost dialog, so defer to them when present.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            closeModal('reminders-modal');
        });
    }

    const list = modal.querySelector('#reminders-list');
    renderRemindersList(list, Array.isArray(reminders) ? reminders : []);
    openModal('reminders-modal');
}

function renderRemindersList(list, reminders) {
    bindRemindersListHandlers(list);
    if (reminders.length === 0) {
        list.innerHTML = EMPTY_REMINDERS_HTML;
        return;
    }
    const now = Date.now();
    list.innerHTML = reminders.map((reminder) => {
        const due = isReminderDue(reminder, now);
        const when = formatTimestamp(reminder.due_at ?? reminder.due_at_iso);
        const meta = `${due ? 'Due' : 'Remind at'}${when ? ' · ' + when : ''}`;
        const place = reminder.channel_name || 'Direct message';
        return `
            <div class="feature-list-item${due ? ' is-due' : ''}" data-reminder-id="${escapeAttribute(reminder.id)}" data-reminder-msg-id="${escapeAttribute(reminder.message_id)}" data-reminder-conv-id="${escapeAttribute(reminder.channel_id || reminder.conversation_id || '')}" role="button" tabindex="0" aria-label="Jump to reminded message">
                <div class="feature-item-icon"><i class="ph ph-alarm"></i></div>
                <div class="feature-item-content">
                    <div class="feature-item-title">${escapeHtml((reminder.content_preview || '').substring(0, 80) || 'Reminded message')}</div>
                    <div class="feature-item-preview">${escapeHtml(place)}</div>
                    <div class="feature-item-meta">${escapeHtml(meta)}${due ? ' <span class="feature-item-due-badge">Due</span>' : ''}</div>
                </div>
                <button class="icon-btn feature-item-remove" data-reminder-id="${escapeAttribute(reminder.id)}" title="Dismiss reminder" aria-label="Dismiss reminder">&times;</button>
            </div>
        `;
    }).join('');
}

// Delegate from the stable container (same lifecycle as bookmarks): survives
// re-renders, so the handlers are bound exactly once per modal.
function bindRemindersListHandlers(list) {
    if (list.dataset.reminderHandlerBound) return;
    const dismissInFlight = new Set();
    list.addEventListener('click', async (e) => {
        const dismissBtn = e.target.closest('.feature-item-remove');
        if (dismissBtn) {
            e.stopPropagation();
            const reminderId = dismissBtn.dataset.reminderId;
            if (!reminderId || dismissInFlight.has(reminderId)) return;
            dismissInFlight.add(reminderId);
            dismissBtn.disabled = true;
            dismissBtn.setAttribute?.('aria-busy', 'true');
            try {
                const res = await PlexiAPI.dismissReminder(reminderId);
                if (!res.error) {
                    const row = dismissBtn.closest('.feature-list-item');
                    const hadFocus = document.activeElement === dismissBtn;
                    const slot = row
                        ? Array.prototype.indexOf.call(
                            list.querySelectorAll('.feature-list-item'), row,
                        )
                        : -1;
                    if (row) row.remove();
                    if (!list.querySelector('.feature-list-item')) {
                        list.innerHTML = EMPTY_REMINDERS_HTML;
                    }
                    if (hadFocus) {
                        const rows = list.querySelectorAll('.feature-list-item');
                        const nextRow = rows[Math.min(Math.max(slot, 0), rows.length - 1)];
                        const nextBtn = nextRow && nextRow.querySelector('.feature-item-remove');
                        if (nextBtn) {
                            nextBtn.focus();
                        } else {
                            if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                            list.focus();
                        }
                    }
                    window.showToast('Reminder dismissed', 'success');
                } else {
                    window.showToast('Failed to dismiss reminder', 'error');
                }
            } catch (err) {
                window.showToast('Failed to dismiss reminder: ' + (err?.message || 'network error'), 'error');
            } finally {
                dismissInFlight.delete(reminderId);
                dismissBtn.disabled = false;
                dismissBtn.removeAttribute?.('aria-busy');
            }
            return;
        }

        const row = e.target.closest('.feature-list-item[data-reminder-id]');
        if (!row) return;
        const msgId = row.dataset.reminderMsgId;
        const targetId = row.dataset.reminderConvId;
        if (!msgId) return;
        closeModal('reminders-modal');
        const currentChannelId = AppState.currentChannel?.id;
        if (targetId && String(targetId) !== String(currentChannelId)) {
            try {
                if (typeof window.selectChannel === 'function') {
                    await window.selectChannel(targetId);
                } else if (typeof selectChannel === 'function') {
                    await selectChannel(targetId);
                }
            } catch (err) {
                console.warn('Failed to switch channel for reminder:', err);
            }
        }
        if (typeof window.scrollToMessage === 'function') {
            window.scrollToMessage(msgId);
        }
    });
    // Rows are the jump trigger: make them operable like buttons (see
    // features/bookmarks.js) by routing Enter/Space on the row itself through
    // the same delegated click path.
    list.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const row = e.target.closest('.feature-list-item[data-reminder-id]');
        if (!row || e.target !== row) return;
        e.preventDefault();
        row.click();
    });
    list.dataset.reminderHandlerBound = 'true';
}

// The context-menu "Remind me" submenu is an async POST. Collapse repeat
// activations for the same message+preset while that POST is in flight.
const addReminderInFlight = new Set();

export async function addReminderFromMessage(message, preset, button = null) {
    if (!message || message.id == null) return;
    if (!dueAtForPreset(preset)) return;
    const flightKey = `${String(message.id)}:${preset}`;
    if (addReminderInFlight.has(flightKey)) return;

    addReminderInFlight.add(flightKey);
    if (button) {
        button.disabled = true;
        button.setAttribute?.('aria-busy', 'true');
    }
    try {
        const dueAt = dueAtForPreset(preset);
        const result = await PlexiAPI.createReminder(message.id, { preset, dueAt });
        if (result.error) {
            window.showToast('Failed to set reminder: ' + result.error.message, 'error');
        } else {
            window.showToast('Reminder set', 'success');
        }
    } catch (err) {
        window.showToast('Failed to set reminder: ' + (err?.message || 'network error'), 'error');
    } finally {
        addReminderInFlight.delete(flightKey);
        if (button) {
            button.disabled = false;
            button.removeAttribute?.('aria-busy');
        }
    }
}

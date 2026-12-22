import { escapeHtml, showToast, formatTimestamp } from './utils.js';
// Windowed rendering for the server-controlled audit-log list. A hostile or
// oversized API response must not mount one DOM node per entry. Installing
// window.BoundedList here is a side effect (same pattern as bookmarks/bots).
import '../ui/bounded-list.js';
import { openModal, closeModal } from '../ui/modal.js';

/**
 * Field-level validation feedback for the report form.
 *
 * A failed client-side submit used to write only the form-level #report-error
 * node: the offending control was not flagged, had no link to the message,
 * kept focus on the submit button and stayed marked invalid after the user
 * corrected it. Flag the control, announce the specific message, move focus
 * there, and clear the state as soon as the value is corrected. Server-side
 * errors keep writing to the same inline node and are deliberately untouched.
 */
const REPORT_FIELD_ERROR_HANDLER = Symbol('pcxReportFieldErrorHandler');

function clearReportFieldError(fieldId, errorId) {
    const field = document.getElementById?.(fieldId);
    const error = document.getElementById?.(errorId);
    if (field && field[REPORT_FIELD_ERROR_HANDLER]) {
        field.removeEventListener('input', field[REPORT_FIELD_ERROR_HANDLER]);
        delete field[REPORT_FIELD_ERROR_HANDLER];
    }
    if (field) {
        field.removeAttribute('aria-invalid');
        const kept = (field.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter((token) => token && token !== errorId);
        if (kept.length) field.setAttribute('aria-describedby', kept.join(' '));
        else field.removeAttribute('aria-describedby');
    }
    if (error) error.textContent = '';
}

function flagReportFieldError(fieldId, errorId, message) {
    const field = document.getElementById?.(fieldId);
    const error = document.getElementById?.(errorId);
    if (!field || !error) return;
    clearReportFieldError(fieldId, errorId);
    error.textContent = message;
    error.setAttribute('role', 'alert');
    error.setAttribute('aria-live', 'assertive');
    field.setAttribute('aria-invalid', 'true');
    const describedBy = (field.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((token) => token && token !== errorId);
    describedBy.push(errorId);
    field.setAttribute('aria-describedby', describedBy.join(' '));
    field.focus();
    const onCorrection = () => clearReportFieldError(fieldId, errorId);
    field[REPORT_FIELD_ERROR_HANDLER] = onCorrection;
    field.addEventListener('input', onCorrection);
}

export async function showEnhancedReportModal(message = null, userId = null) {
    let modal = document.getElementById('enhanced-report-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'enhanced-report-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="report-modal-title"><i class="ph ph-flag"></i> Report Content</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <form id="enhanced-report-form">
                    <input type="hidden" id="report-message-id">
                    <input type="hidden" id="report-user-id">
                    <div class="form-group">
                        <label for="report-category">Category</label>
                        <select id="report-category" class="form-input">
                            <option value="harassment">Harassment</option>
                            <option value="spam">Spam</option>
                            <option value="hate_speech">Hate Speech</option>
                            <option value="threats">Threats / Violence</option>
                            <option value="illegal">Illegal Content</option>
                            <option value="other" selected>Other</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="report-priority">Priority</label>
                        <select id="report-priority" class="form-input">
                            <option value="low">Low</option>
                            <option value="medium" selected>Medium</option>
                            <option value="high">High</option>
                            <option value="critical">Critical</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="report-reason">Reason</label>
                        <textarea id="report-reason" class="form-input" rows="3" maxlength="500" placeholder="Describe the issue..." required></textarea>
                    </div>
                    <div class="form-group">
                        <label for="report-evidence-urls">Evidence URLs (one per line, optional)</label>
                        <textarea id="report-evidence-urls" class="form-input" rows="2" maxlength="8000" placeholder="https://..."></textarea>
                    </div>
                    <div id="report-error" class="error-message" role="alert" aria-live="assertive"></div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                        <button type="submit" class="btn btn-danger">Submit Report</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(modal);

        // The dialog is routed through the shared openModal/closeModal stack,
        // which captures/restores the opener and owns Escape and Tab
        // containment. `_focusFirst` stays as a small local helper so focus
        // lands on a real control (not the modal wrapper) on every open,
        // including repeat opens after an account switch.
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
        const close = () => closeModal('enhanced-report-modal');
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

        modal.querySelector('#enhanced-report-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const submitBtn = form?.querySelector?.('button[type="submit"]');
            if (submitBtn?.disabled) return;
            const originalLabel = submitBtn?.textContent;
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.setAttribute('aria-busy', 'true');
                submitBtn.textContent = 'Sending…';
            }
            form?.setAttribute?.('aria-busy', 'true');

            const errorEl = modal.querySelector('#report-error');
            clearReportFieldError('report-reason', 'report-error');

            try {
                const reason = modal.querySelector('#report-reason').value.trim();
                if (!reason) {
                    flagReportFieldError('report-reason', 'report-error', 'Reason is required');
                    return;
                }

                const evidenceUrls = modal.querySelector('#report-evidence-urls').value.trim();
                const msgId = modal.querySelector('#report-message-id').value;
                const userId = modal.querySelector('#report-user-id').value;

                const data = {
                    target_type: msgId ? 'message' : 'user',
                    target_id: msgId || userId,
                    category: modal.querySelector('#report-category').value,
                    priority: modal.querySelector('#report-priority').value,
                    reason,
                    evidence_urls: evidenceUrls
                        ? evidenceUrls.split(/\r?\n/).map(url => url.trim()).filter(Boolean)
                        : null,
                };

                if (msgId) {
                    data.channel_id = String(AppState.currentChannel?.id || '');
                }

                const result = await PlexiAPI.submitEnhancedReport(data);
                if (result.error) {
                    errorEl.textContent = result.error.message;
                } else {
                    showToast('Report submitted. Thank you!', 'success');
                    modal._close();
                }
            } catch (err) {
                errorEl.textContent = err?.message || 'Failed to submit report';
            } finally {
                form?.removeAttribute?.('aria-busy');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.removeAttribute('aria-busy');
                    if (originalLabel !== undefined) submitBtn.textContent = originalLabel;
                }
            }
        });
    }

    modal.querySelector('#report-message-id').value = message?.id || '';
    modal.querySelector('#report-user-id').value = userId || message?.author_id || '';
    modal.querySelector('#report-reason').value = '';
    modal.querySelector('#report-evidence-urls').value = '';
    clearReportFieldError('report-reason', 'report-error');

    openModal('enhanced-report-modal');
    modal._focusFirst();
}

export async function showUserAuditLogsModal(serverId = null) {
    const result = await PlexiAPI.getUserAuditLogs(serverId);
    if (result.error) {
        showToast('Failed to load audit logs: ' + result.error.message, 'error');
        return;
    }

    const entries = result.entries || result || [];
    let modal = document.getElementById('user-audit-logs-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'user-audit-logs-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="audit-logs-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="audit-logs-modal-title"><i class="ph ph-clipboard"></i> Your Audit Logs</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="form-group">
                        <select id="audit-log-server-filter" class="form-input" aria-label="Filter by server">
                            <option value="">All Servers</option>
                        </select>
                    </div>
                    <div id="user-audit-logs-list" class="feature-list" aria-live="polite"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const close = () => closeModal('user-audit-logs-modal');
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

        const filter = modal.querySelector('#audit-log-server-filter');
        // Build the option list in one parse instead of re-parsing the whole
        // <select> once per server.
        filter.insertAdjacentHTML(
            'beforeend',
            AppState.servers
                .map(
                    (s) =>
                        `<option value="${escapeHtml(String(s.id))}">${escapeHtml(s.name)}</option>`,
                )
                .join(''),
        );

        const reloadAuditLogs = async () => {
            const sid = filter.value || null;
            const res = await PlexiAPI.getUserAuditLogs(sid);
            // PlexiAPI.request resolves with ``{error}`` rather than throwing,
            // so the failure has to be read from the result: without this the
            // error object fell through to the renderer, whose ``entries.map``
            // threw on it, leaving the list stale and the filter unresponsive.
            if (res.error) {
                showToast('Failed to load audit logs: ' + res.error.message, 'error');
                return;
            }
            const filtered = res.entries || res || [];
            _renderAuditLogEntries(modal.querySelector('#user-audit-logs-list'), filtered, modal.querySelector('.modal-content'), {
                filtered: !!sid,
                onClearFilter: () => {
                    filter.value = '';
                    void reloadAuditLogs();
                },
            });
        };
        filter.addEventListener('change', () => { void reloadAuditLogs(); });
        // Reused by the empty state's clear action on later opens, when the
        // modal (and its listener) already exists.
        modal._reloadAuditLogs = reloadAuditLogs;
    }

    const list = modal.querySelector('#user-audit-logs-list');
    const filterEl = modal.querySelector('#audit-log-server-filter');
    _renderAuditLogEntries(list, entries, modal.querySelector('.modal-content'), {
        filtered: !!(serverId || filterEl?.value),
        onClearFilter: () => {
            if (filterEl) filterEl.value = '';
            void modal._reloadAuditLogs?.();
        },
    });
    openModal('user-audit-logs-modal');
}

const actionIcons = {
    server_create: '<i class="ph ph-buildings"></i>', server_update: '<i class="ph ph-pencil-simple"></i>', server_delete: '<i class="ph ph-trash"></i>',
    channel_create: '<i class="ph ph-pencil-simple"></i>', channel_update: '<i class="ph ph-pencil-simple"></i>', channel_delete: '<i class="ph ph-trash"></i>',
    role_create: '<i class="ph ph-shield"></i>', role_update: '<i class="ph ph-shield"></i>', role_delete: '<i class="ph ph-trash"></i>',
    member_join: '<i class="ph ph-user-plus"></i>', member_leave: '<i class="ph ph-sign-out"></i>', member_kick: '<i class="ph ph-user-minus"></i>', member_ban: '<i class="ph ph-prohibit"></i>',
    message_delete: '<i class="ph ph-trash"></i>', invite_create: '<i class="ph ph-link"></i>', invite_delete: '<i class="ph ph-link"></i>',
};

// `actionIcons` is a plain object, so a bare `actionIcons[key]` read also sees
// inherited properties. With `entry.action_type` supplied by the audit-log API,
// a key such as `__proto__`, `constructor` or `toString` resolves to an
// inherited object/function, and — worse — if any code has polluted
// `Object.prototype` (e.g. `{ iconHtml: '<img onerror=...>' }`), an unknown
// action whose name matches that key would splice attacker-controlled markup
// straight into the list's innerHTML. Restrict the lookup to own keys and fall
// back to the inert default icon for everything else.
const DEFAULT_ACTION_ICON = '<i class="ph ph-clipboard"></i>';
function auditActionIcon(actionType) {
    const key = typeof actionType === 'string' ? actionType : '';
    return Object.prototype.hasOwnProperty.call(actionIcons, key)
        ? actionIcons[key]
        : DEFAULT_ACTION_ICON;
}

// Bounded LRU memo for the per-row derivation. `_renderAuditLogEntries` asks
// for a fresh row for every newly mounted window item (and on every scroll
// swap), so the same action/server/timestamp triple was escaped, looked up and
// formatted over and over. Only already-validated values are cached: the
// own-key icon guard and both formatting helpers still run in full on every
// miss, and a hit can only return what those guards produced for the very same
// inputs. The key length-prefixes every input the row reads and tags its type,
// so no two distinct inputs collide and no input change can serve stale data.
// A hostile/large log cannot grow the cache past AUDIT_ROW_CACHE_CAP, and an
// oversized key is still fully guarded but never retained.
export const AUDIT_ROW_CACHE_CAP = 128;
export const AUDIT_ROW_MAX_KEY_LENGTH = 4096;
export const auditRowCache = new Map();
export const auditRowStats = { computations: 0, hits: 0 };

/** Diagnostics reset for perf regression tests. */
export function resetAuditRowStats() {
    auditRowStats.computations = 0;
    auditRowStats.hits = 0;
}

/** Maintenance / memory-pressure escape hatch. */
export function clearAuditRowCaches() {
    auditRowCache.clear();
}

function _auditRowPart(value) {
    const s = String(value == null ? '' : value);
    return `${typeof value}:${s.length}:${s}`;
}

/** Every input the row derivation reads, unambiguously encoded. */
function _auditRowKey(entry) {
    const e = entry && typeof entry === 'object' ? entry : {};
    return [
        'a:' + _auditRowPart(e.action_type),
        's:' + _auditRowPart(e.server_name),
        'c:' + _auditRowPart(e.created_at),
        't:' + _auditRowPart(e.timestamp),
    ].join('|');
}

/**
 * Derive the escaped / validated values for one audit row, memoized in a
 * bounded LRU. On a hit the returned row is the exact frozen result an earlier
 * full guarded computation produced for the same key.
 */
export function auditEntryRow(entry) {
    const key = _auditRowKey(entry);
    const cacheable = key.length <= AUDIT_ROW_MAX_KEY_LENGTH;
    const cached = cacheable ? auditRowCache.get(key) : undefined;
    if (cached !== undefined) {
        auditRowStats.hits += 1;
        // Refresh LRU recency without touching the immutable, validated row.
        auditRowCache.delete(key);
        auditRowCache.set(key, cached);
        return cached;
    }

    auditRowStats.computations += 1;
    const e = entry && typeof entry === 'object' ? entry : {};
    const row = Object.freeze({
        icon: auditActionIcon(e.action_type),
        actionText: escapeHtml(e.action_type || 'Action'),
        serverPrefix: e.server_name ? escapeHtml(e.server_name) + ' • ' : '',
        timeText: formatTimestamp(e.created_at || e.timestamp),
    });
    if (cacheable) {
        if (auditRowCache.size >= AUDIT_ROW_CACHE_CAP) {
            auditRowCache.delete(auditRowCache.keys().next().value);
        }
        auditRowCache.set(key, row);
    }
    return row;
}

// The row markup the unwindowed renderer produced, kept as one template so the
// mounted head of a large list is byte-for-byte identical to a small list's
// full render. The memoized row supplies the already-validated values; only
// the number of rows mounted by the caller changes.
export function auditEntryHtml(entry) {
    const row = auditEntryRow(entry);
    return `
        <div class="feature-list-item">
            <div class="feature-item-icon">${row.icon}</div>
            <div class="feature-item-content">
                <div class="feature-item-title">${row.actionText}</div>
                <div class="feature-item-meta">
                    ${row.serverPrefix}
                    ${row.timeText}
                </div>
            </div>
        </div>
    `;
}

export function _renderAuditLogEntries(container, entries, viewportContainer, emptyContext = {}) {
    if (!container) return;
    if (!Array.isArray(entries) || entries.length === 0) {
        window.BoundedList.dispose(container);
        // A server filter that returns nothing used to paint the same
        // "No audit log entries found." as a truly empty log, so the user
        // could not tell the filter from the data and had no way back. Name
        // the filter and offer the action that clears it.
        if (emptyContext && emptyContext.filtered) {
            container.innerHTML = '<div class="feature-empty">No audit log entries match this server filter. <button type="button" class="btn btn-secondary btn-sm" data-audit-clear-filter>Show all servers</button></div>';
            container.querySelector('[data-audit-clear-filter]')?.addEventListener('click', () => {
                if (typeof emptyContext.onClearFilter === 'function') emptyContext.onClearFilter();
            });
        } else {
            container.innerHTML = '<div class="feature-empty">No audit log entries found.</div>';
        }
        return;
    }

    window.BoundedList.render(container, entries, {
        viewportContainer: viewportContainer || container,
        // An index-based key is unique even when the API repeats ids, and is
        // stable for the lifetime of one render, so a scroll swap reuses the
        // exact node (and any listeners) for rows that survive it.
        getKey: (entry, index) => `audit:${index}:${String(entry?.id ?? '')}`,
        createItem: (entry) => auditEntryHtml(entry),
    });
}
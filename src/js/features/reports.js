import { escapeHtml, showToast, formatTimestamp } from './utils.js';
// Windowed rendering for the server-controlled audit-log list. A hostile or
// oversized API response must not mount one DOM node per entry. Installing
// window.BoundedList here is a side effect (same pattern as bookmarks/bots).
import '../ui/bounded-list.js';

export async function showEnhancedReportModal(message = null, userId = null) {
    let modal = document.getElementById('enhanced-report-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'enhanced-report-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content" role="dialog" aria-modal="true">
                <div class="modal-header">
                    <h2><i class="ph ph-flag"></i> Report Content</h2>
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
                    <div id="report-error" class="error-message"></div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-secondary" data-close aria-label="Close">Cancel</button>
                        <button type="submit" class="btn btn-danger">Submit Report</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));

        modal.querySelector('#enhanced-report-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const errorEl = modal.querySelector('#report-error');
            errorEl.textContent = '';

            const reason = modal.querySelector('#report-reason').value.trim();
            if (!reason) { errorEl.textContent = 'Reason is required'; return; }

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
                modal.classList.add('hidden');
            }
        });
    }

    modal.querySelector('#report-message-id').value = message?.id || '';
    modal.querySelector('#report-user-id').value = userId || message?.author_id || '';
    modal.querySelector('#report-reason').value = '';
    modal.querySelector('#report-evidence-urls').value = '';

    modal.classList.remove('hidden');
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
            <div class="modal-content modal-large" role="dialog" aria-modal="true">
                <div class="modal-header">
                    <h2><i class="ph ph-clipboard"></i> Your Audit Logs</h2>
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
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));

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

        filter.addEventListener('change', async () => {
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
            _renderAuditLogEntries(modal.querySelector('#user-audit-logs-list'), filtered, modal.querySelector('.modal-content'));
        });
    }

    const list = modal.querySelector('#user-audit-logs-list');
    _renderAuditLogEntries(list, entries, modal.querySelector('.modal-content'));
    modal.classList.remove('hidden');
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

// The row markup the unwindowed renderer produced, kept as one template so the
// mounted head of a large list is byte-for-byte identical to a small list's
// full render. Every value still flows through the same escapers/helpers; only
// the number of rows mounted by the caller changes.
function auditEntryHtml(entry) {
    return `
        <div class="feature-list-item">
            <div class="feature-item-icon">${auditActionIcon(entry.action_type)}</div>
            <div class="feature-item-content">
                <div class="feature-item-title">${escapeHtml(entry.action_type || 'Action')}</div>
                <div class="feature-item-meta">
                    ${entry.server_name ? escapeHtml(entry.server_name) + ' • ' : ''}
                    ${formatTimestamp(entry.created_at || entry.timestamp)}
                </div>
            </div>
        </div>
    `;
}

export function _renderAuditLogEntries(container, entries, viewportContainer) {
    if (!container) return;
    if (!Array.isArray(entries) || entries.length === 0) {
        window.BoundedList.dispose(container);
        container.innerHTML = '<div class="feature-empty">No audit log entries found.</div>';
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
// Usability/a11y regression: both self-managed "Report Content" and
// "Your Audit Logs" dialogs in reports.js expose role="dialog" and aria-modal
// but had no accessible name. A screen reader announced them as just "dialog",
// so the user could not tell which one had opened. Each dialog must expose a
// resolvable name via aria-labelledby pointing at its real, visible <h2> title,
// matching the forward/profile/bookmarks/push dialog pattern.
//
// Assertions are deliberately scalar/boolean (a single resolved name string and
// the name attribute) so the test never deep-diffs a happy-dom DOM object and
// stays inside the no-dom-deep-diff ratchet.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;
globalThis.AppState = {
    servers: [],
    channels: [],
    currentServer: {},
    currentChannel: {},
    currentUser: { id: 'user-1' },
};
globalThis.PlexiAPI = {
    getUserAuditLogs: async () => ({ entries: [] }),
};
globalThis.showToast = () => {};
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showEnhancedReportModal, showUserAuditLogsModal } = await import(
    '../../src/js/features/reports.js'
);

/**
 * Resolve the accessible name the way an assistive tech would: aria-labelledby
 * to a real, visible element wins; otherwise a non-empty aria-label. A dangling
 * id reference resolves to no name.
 * @returns {string} the resolved name (empty string means unnamed)
 */
function resolveAccessibleName(dialog) {
    const labelledBy = dialog.getAttribute('aria-labelledby');
    if (labelledBy) {
        const parts = labelledBy
            .trim()
            .split(/\s+/)
            .map((id) => dialog.ownerDocument.getElementById(id))
            .filter((el) => el
                && el.getAttribute('aria-hidden') !== 'true'
                && !el.closest('[hidden]')
                && !el.closest('[aria-hidden="true"]'))
            .map((el) => (el.textContent || '').trim())
            .filter(Boolean);
        return parts.join(' ');
    }
    const label = dialog.getAttribute('aria-label');
    return label ? label.trim() : '';
}

test('Report Content dialog opens with a resolvable accessible name', async () => {
    document.getElementById('enhanced-report-modal')?.remove();
    await showEnhancedReportModal({ id: 'msg-1' });

    const dialog = document.querySelector('#enhanced-report-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');
    assert.equal(dialog.getAttribute('aria-labelledby'), 'report-modal-title',
        'dialog points at its visible title');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.match(name, /report/i, 'accessible name describes the report dialog');
});

test('Your Audit Logs dialog opens with a resolvable accessible name', async () => {
    document.getElementById('user-audit-logs-modal')?.remove();
    await showUserAuditLogsModal();

    const dialog = document.querySelector('#user-audit-logs-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');
    assert.equal(dialog.getAttribute('aria-labelledby'), 'audit-logs-modal-title',
        'dialog points at its visible title');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.match(name, /audit logs/i, 'accessible name describes the audit-log dialog');
});

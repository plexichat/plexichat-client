// An unknown audit action is rendered verbatim (formatAuditAction lowercases
// it) into the audit-log list innerHTML. A hostile action string from the
// server therefore became live markup. The rendered action text must be
// escaped; known action labels must still read cleanly.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
window.sanitizeUrl = sanitize.sanitizeUrl;
globalThis.formatTimestamp = () => '12:00';
globalThis.showElementLoading = () => {};

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

globalThis.PlexiAPI = {
    async getAuditLog() {
        return [
            { user: { username: 'evil' }, action: PAYLOAD, target_name: 'x', created_at: 1 },
            { user: { username: 'ok' }, action: 'MEMBER_BAN', target_name: 'y', created_at: 2 },
        ];
    },
};

const { loadServerAuditLog } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

test('unknown audit actions render as inert text, known labels still read', async () => {
    document.body.innerHTML = '<div id="audit-log-list"></div>';
    await loadServerAuditLog('srv-1');

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const html = String(document.getElementById('audit-log-list').innerHTML);
    assert.ok(!html.includes('<img'), 'payload must not become an element');
    assert.ok(html.includes('&lt;img'), 'payload markup must be escaped');
    assert.ok(html.includes('banned member'), 'known action label still renders');
});

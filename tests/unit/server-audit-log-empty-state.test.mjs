// Usability/a11y: the server-settings audit log painted a bare
// "No audit log entries" into #audit-log-list, a plain region with no live
// semantics. A screen-reader user got no announcement and every user got no
// explanation of what the log is for. The empty state is now a polite status
// that says what will appear there. Scalar/text assertions only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.showElementLoading = (el, message) => { if (el) el.textContent = message; };
window.showElementLoading = globalThis.showElementLoading;
globalThis.formatTimestamp = () => '12:00';

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: 'srv-a' },
    channels: {},
    servers: [],
    roles: {},
};
globalThis.PlexiAPI = window.PlexiAPI = {};

const { loadServerAuditLog } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

test('an empty server audit log is a polite status that explains the log', async () => {
    document.body.innerHTML = '<div class="audit-log-list" id="audit-log-list" tabindex="0" role="region" aria-label="Audit log"></div>';
    PlexiAPI.getAuditLog = async () => [];

    await loadServerAuditLog('srv-a');

    const list = document.getElementById('audit-log-list');
    const status = list.querySelector('[role="status"]');
    assert.ok(status, 'the empty state is a status');
    assert.equal(status.getAttribute('aria-live'), 'polite', 'it announces politely');
    assert.match(list.textContent, /No audit log entries yet/);
    assert.match(list.textContent, /will appear here/,
        'the user learns what the log will contain');
});

test('entries still render as rows, not as the empty status (non-vacuity)', async () => {
    document.body.innerHTML = '<div id="audit-log-list"></div>';
    PlexiAPI.getAuditLog = async () => ([
        { user: { username: 'alice' }, action: 'MEMBER_BAN', target_name: 'bob', created_at: 1 },
    ]);

    await loadServerAuditLog('srv-a');

    const list = document.getElementById('audit-log-list');
    assert.equal(list.querySelector('[role="status"]'), null);
    assert.match(list.textContent, /alice/);
    assert.match(list.textContent, /banned member/);
});

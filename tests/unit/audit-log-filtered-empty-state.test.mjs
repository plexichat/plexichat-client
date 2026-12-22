// Usability: a server-filtered audit log that came back empty rendered the
// same "No audit log entries found." as a log with no entries at all. The user
// could not tell the filter from the data and had no way back to all servers.
// The empty state now names the filter and offers a Show all servers action.
// Scalar/boolean assertions only -- no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const toasts = [];
window.showToast = (msg) => toasts.push(String(msg));
globalThis.showToast = window.showToast;

globalThis.AppState = {
    servers: [{ id: 'srv-1', name: 'Alpha' }],
    currentServer: null,
    currentChannel: null,
};
window.AppState = globalThis.AppState;

const calls = [];
globalThis.PlexiAPI = {
    getUserAuditLogs: async (serverId) => {
        calls.push(serverId ?? null);
        return { entries: [] };
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

const { _renderAuditLogEntries, showUserAuditLogsModal } = await import(
    '../../src/js/features/reports.js'
);

function mountList() {
    document.body.innerHTML = '<div id="audit-logs"></div>';
    return document.getElementById('audit-logs');
}

test('a filtered empty log names the filter and offers the way back', () => {
    const container = mountList();
    let cleared = 0;
    _renderAuditLogEntries(container, [], container, {
        filtered: true,
        onClearFilter: () => { cleared += 1; },
    });

    assert.match(container.textContent, /No audit log entries match this server filter/,
        'the filtered case is distinguished from a truly empty log');
    assert.doesNotMatch(container.textContent, /No audit log entries found\./);
    const action = container.querySelector('[data-audit-clear-filter]');
    assert.equal(action?.tagName, 'BUTTON', 'a way back to all servers is offered');
    action.click();
    assert.equal(cleared, 1, 'the action invokes the supplied reset');
});

test('an unfiltered empty log keeps the plain copy and no action', () => {
    const container = mountList();
    _renderAuditLogEntries(container, [], container);
    assert.match(container.textContent, /No audit log entries found/);
    assert.equal(container.querySelector('[data-audit-clear-filter]'), null);
});

test('the modal filter produces the filtered state and clears back to all servers', async () => {
    calls.length = 0;
    document.body.innerHTML = '';
    await showUserAuditLogsModal(null);
    assert.deepEqual(calls, [null], 'the initial load is unfiltered');

    const modal = document.getElementById('user-audit-logs-modal');
    const filter = modal.querySelector('#audit-log-server-filter');
    filter.value = 'srv-1';
    filter.dispatchEvent(new window.Event('change'));
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    const list = modal.querySelector('#user-audit-logs-list');
    assert.deepEqual(calls, [null, 'srv-1'], 'the filter reloads with the server id');
    assert.match(list.textContent, /match this server filter/);

    list.querySelector('[data-audit-clear-filter]').click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    assert.equal(filter.value, '', 'the filter is reset');
    assert.deepEqual(calls, [null, 'srv-1', null], 'the unfiltered log is reloaded');
    assert.match(list.textContent, /No audit log entries found/);
});

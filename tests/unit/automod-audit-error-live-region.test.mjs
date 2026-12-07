/**
 * A11y regression: a failed AutoMod audit violation-details fetch wrote the
 * failure into #automod-audit-error purely visually (style.display +
 * textContent) with no role=alert and no aria-live, so screen-reader users
 * were never told the async load failed. The inline error now carries alert
 * live-region semantics. Assertions are scalar / attribute only (no DOM
 * deep-diff, per lane rules).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

let nextResult = { error: { message: 'offline' } };
globalThis.AppState = { currentServer: { id: 'server-1' } };
globalThis.PlexiAPI = {
    getServerAutomodViolation: async () => nextResult,
};
globalThis.formatTimestamp = () => 'just now';

const { showAutoModAuditModal } = await import('../../src/js/ui/modal.js');

function errorEl() {
    return document.getElementById('automod-audit-error');
}

test('a failed violation load is an inline alert with live-region semantics', async () => {
    nextResult = { error: { message: 'offline' } };
    await showAutoModAuditModal('v-1');

    const error = errorEl();
    assert.ok(error, 'the inline audit error node exists');
    assert.equal(error.getAttribute('role'), 'alert', 'error is an alert region');
    assert.equal(error.getAttribute('aria-live'), 'assertive', 'error is announced assertively');
    assert.equal(error.style.display, 'block', 'error is shown on failure');
    assert.match(String(error.textContent), /offline/, 'failure copy is present');

    const loading = document.getElementById('automod-audit-loading');
    assert.equal(loading.style.display, 'none', 'loading indicator hidden on failure');
});

test('a successful load leaves the alert hidden and renders the details', async () => {
    nextResult = { data: { id: 'v-2', created_at: 1700000000 } };
    await showAutoModAuditModal('v-2');

    const error = errorEl();
    assert.equal(error.getAttribute('role'), 'alert', 'semantics persist on the reused node');
    assert.equal(error.getAttribute('aria-live'), 'assertive');
    assert.equal(error.style.display, 'none', 'no error is shown on success');
    const details = document.getElementById('automod-audit-details');
    assert.equal(details.style.display, 'block', 'details are rendered on success');
});

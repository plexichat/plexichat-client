// Regression: showAutoModAuditModal interpolated server-controlled violation
// fields into an innerHTML template through the mutable `window.escapeHtml`
// bridge even though it imports the real escapeHtml helper. When that bridge
// was absent the modal threw and showed an error; when clobbered (DOM
// clobbering / another script) untrusted fields were parsed as markup.
// Escaping now always uses the statically imported implementation.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const PWN = '<img src=x onerror="window.__pwned=1">';
const violation = {
    id: PWN + 'v-1',
    rule_type: PWN + 'keyword',
    severity: PWN + 'high',
    matched_content: PWN + 'bad word',
    actions_taken: [PWN + 'delete'],
    user_id: PWN + 'u-1',
    channel_id: PWN + 'c-1',
    created_at: 1700000000,
    metadata: {
        rate_tracking: {
            count: PWN + '3',
            max_violations_before_action: PWN + '5',
        },
    },
};

globalThis.AppState = { currentServer: { id: 'server-1' } };
globalThis.PlexiAPI = {
    getServerAutomodViolation: async () => ({ data: violation }),
};
globalThis.formatTimestamp = () => 'just now';

const { showAutoModAuditModal } = await import('../../src/js/ui/modal.js');

async function render() {
    window.__pwned = undefined;
    await showAutoModAuditModal('v-1');
    return document.getElementById('automod-audit-details');
}

function assertSafe(details) {
    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(details.querySelector('img'), null, 'no element was injected');
    assert.equal(details.querySelectorAll('[onerror]').length, 0);
    assert.ok(details.textContent.includes(PWN + 'v-1'), 'the raw value is shown as text');
    assert.ok(details.style.display === 'block', 'details rendered instead of the error path');
    const error = document.getElementById('automod-audit-error');
    assert.equal(error.style.display, 'none');
}

test('violation fields are escaped with no window.escapeHtml bridge installed', async () => {
    assert.equal(typeof window.escapeHtml, 'undefined');
    assertSafe(await render());
});

test('violation fields stay inert even if the bridge is clobbered to identity', async () => {
    window.escapeHtml = (value) => String(value ?? '');
    assertSafe(await render());
});

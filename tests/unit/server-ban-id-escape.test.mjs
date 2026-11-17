// The bans list interpolated ban.user_id raw into a data-user-id attribute.
// A hostile id from the server could break out of the attribute and inject
// markup. It must be attribute-escaped.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.showElementLoading = () => {};

const PAYLOAD = '"><img src=x onerror="window.__pwned=1">';

globalThis.PlexiAPI = {
    async getBans() {
        return [{ user_id: PAYLOAD, user: { username: 'Evil' }, reason: 'x' }];
    },
};

const { loadServerBans } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

test('ban user ids are attribute-escaped', async () => {
    document.body.innerHTML = '<div id="bans-list"></div>';
    await loadServerBans('srv-1');

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const html = String(document.getElementById('bans-list').innerHTML);
    assert.ok(!html.includes('<img'), 'payload must not become an element');
    assert.ok(html.includes('&quot;'), 'quote characters escaped');
    assert.ok(html.includes('Evil'), 'legitimate text still renders');
});

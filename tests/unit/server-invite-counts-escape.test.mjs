// Invite uses/max_uses came from the server and were interpolated raw into the
// invites list innerHTML, so a hostile string became live markup. Counts must
// be coerced to finite numbers and escaped; legitimate counts still render.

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

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

globalThis.PlexiAPI = {
    async getServerInvites() {
        return [
            { code: 'evil', uses: PAYLOAD, max_uses: PAYLOAD },
            { code: 'ok', uses: 3, max_uses: 10 },
        ];
    },
};

// The invites loader paints only for the still-active server/account (the
// shared settings list is reused across switches). Reflect that real state.
globalThis.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: 'srv-1' },
};

const { loadServerInvites } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

test('invite counters render as inert text, numeric counts still format', async () => {
    document.body.innerHTML = '<div id="server-invites-list"></div>';
    await loadServerInvites('srv-1');

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const html = String(document.getElementById('server-invites-list').innerHTML);
    assert.ok(!html.includes('<img'), 'payload must not become an element');
    assert.ok(html.includes('0 uses'), 'hostile count coerced to zero');
    assert.ok(html.includes('3/10 uses'), 'legitimate counts still render');
});

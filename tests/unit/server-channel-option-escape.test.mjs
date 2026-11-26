// Channel ids from the server were interpolated raw into <option value="...">
// attributes in the channel-settings and webhook forms. A hostile id could
// close the attribute and inject markup. They must be attribute-escaped while
// still round-tripping to the original id for form submission.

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

function resetGlobals() {
    globalThis.window = window;
    globalThis.document = window.document;
    window.escapeHtml = sanitize.escapeHtml;
    window.escapeAttribute = sanitize.escapeAttribute;
    globalThis.showElementLoading = () => {};
    globalThis.AppState = {
        channels: {
            'srv-1': [
                { id: PAYLOAD, name: 'evil-channel', channel_type: 'text' },
                { id: 'ch-good', name: 'general', channel_type: 'text' },
            ],
        },
        servers: [{ id: 'srv-1' }],
    };
    globalThis.PlexiAPI = {
        async getServerWebhooks() {
            return [];
        },
    };
}

const { loadChannelSettings, loadServerWebhooks } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

test('default and system channel selects escape hostile channel ids', async () => {
    resetGlobals();
    document.body.innerHTML =
        '<select id="default-channel-select"></select><select id="system-channel-select"></select>';

    await loadChannelSettings('srv-1');

    assert.equal(window.__pwned, undefined);
    for (const id of ['default-channel-select', 'system-channel-select']) {
        const select = document.getElementById(id);
        assert.equal(select.querySelectorAll('img').length, 0, `${id}: no injected element`);
        const options = Array.from(select.querySelectorAll('option'));
        assert.equal(options.length, 3, `${id}: placeholder plus two channels`);
        assert.equal(options[1].value, PAYLOAD, `${id}: hostile id round-trips intact`);
        assert.equal(options[2].value, 'ch-good', `${id}: legitimate id unchanged`);
        assert.ok(select.innerHTML.includes('&quot;'), `${id}: quotes escaped`);
    }
});

test('webhook channel select escapes hostile channel ids', async () => {
    resetGlobals();
    document.body.innerHTML =
        '<div id="server-webhooks-list"></div><select id="webhook-channel-select"></select>';

    await loadServerWebhooks('srv-1');

    const select = document.getElementById('webhook-channel-select');
    assert.equal(window.__pwned, undefined);
    assert.equal(select.querySelectorAll('img').length, 0);
    const options = Array.from(select.querySelectorAll('option'));
    assert.equal(options[1].value, PAYLOAD, 'hostile id round-trips intact');
    assert.ok(select.innerHTML.includes('&quot;'), 'quotes escaped in the value attribute');
});

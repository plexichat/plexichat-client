// Bot-directory and bot-request identifiers came from the server and were
// concatenated raw into data-* attributes / <option value> attributes in the
// server settings modal. A hostile id could break out of the attribute and
// inject live markup (stored XSS). Every identifier must be attribute-escaped.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-1' },
    currentServer: { id: 'srv-1' },
};

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.showElementLoading = () => {};

const PAYLOAD = '"><img src=x onerror="window.__pwned=1">';

globalThis.PlexiAPI = {
    async getApprovedBots() {
        return [{ application_id: PAYLOAD, app_name: 'Evil Bot', status: 'active' }];
    },
    async getBotRequests() {
        return [{ id: PAYLOAD, application_id: 'app-1', reason: 'please', status: 'pending' }];
    },
    async getBotDirectory() {
        return { bot_list: [{ id: PAYLOAD, name: 'Evil Directory Bot' }] };
    },
};

const extras = await import('../../src/js/modules/servers/parts/server-extras.js');

function resetGlobals() {
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.AppState = window.AppState = {
        currentUser: { id: 'user-1' },
        currentServer: { id: 'srv-1' },
    };
    window.escapeHtml = sanitize.escapeHtml;
    window.escapeAttribute = sanitize.escapeAttribute;
    globalThis.showElementLoading = () => {};
    globalThis.PlexiAPI = {
        async getApprovedBots() {
            return [{ application_id: PAYLOAD, app_name: 'Evil Bot', status: 'active' }];
        },
        async getBotRequests() {
            return [{ id: PAYLOAD, application_id: 'app-1', reason: 'please', status: 'pending' }];
        },
        async getBotDirectory() {
            return { bot_list: [{ id: PAYLOAD, name: 'Evil Directory Bot' }] };
        },
    };
}

test('approved bot application ids cannot break out of data-app-id', () => {
    resetGlobals();
    document.body.innerHTML = '<div id="server-bots-list"></div>';
    extras.renderServerBotsList('srv-1', [
        { application_id: PAYLOAD, app_name: 'Evil Bot', status: 'active' },
        { application_id: 'app-2', app_name: 'Good Bot', status: 'active' },
    ]);

    const list = document.getElementById('server-bots-list');
    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    assert.equal(list.querySelectorAll('img').length, 0, 'payload must not become an element');
    assert.ok(list.innerHTML.includes('&quot;'), 'quotes escaped in the attribute');
    assert.equal(
        list.querySelector('.bot-item').dataset.appId,
        PAYLOAD,
        'escaped attribute still round-trips to the original id',
    );
    assert.equal(list.querySelectorAll('.bot-item').length, 2, 'legitimate rows still render');
});

test('bot request ids cannot break out of data-req-id', () => {
    resetGlobals();
    document.body.innerHTML = '<div id="server-bot-requests-list"></div>';
    extras.renderBotRequestsList('srv-1', [
        { id: PAYLOAD, application_id: 'app-1', reason: 'please', status: 'pending' },
    ]);

    const list = document.getElementById('server-bot-requests-list');
    assert.equal(window.__pwned, undefined);
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.ok(list.innerHTML.includes('&quot;'));
    assert.equal(list.querySelector('.bot-request-item').dataset.reqId, PAYLOAD);
    assert.ok(list.textContent.includes('please'), 'legitimate text still renders');
});

test('bot directory option values cannot break out of value="..."', async () => {
    resetGlobals();
    document.body.innerHTML = '<div id="server-bots-list"></div><select id="bot-request-app-select"></select>';
    await extras.loadServerBots('srv-1');

    const select = document.getElementById('bot-request-app-select');
    const option = select.querySelectorAll('option')[1];
    assert.ok(option, 'an option was rendered');
    assert.equal(window.__pwned, undefined);
    assert.equal(select.querySelectorAll('img').length, 0);
    assert.equal(option.value, PAYLOAD, 'escaped value round-trips to the original id');
    assert.ok(select.innerHTML.includes('&quot;'), 'quotes escaped in the value attribute');
});

// Regression: the server settings-data tab loaders and the AutoMod UI rendered
// server-controlled fields (emoji names, invite codes, webhook names, ban
// reasons, audit targets, AutoMod rule names, role names) into `innerHTML`
// through the mutable `window.escapeHtml` / `window.escapeAttribute` /
// `window.sanitizeUrl` bridges installed by ui/index.js. Those are plain
// writable globals: a page script, a DOM-clobbering gadget, or a load-order
// race where the UI barrel has not run can replace them with identity
// functions, turning every one of those sinks into stored XSS. These modules
// now import the canonical escapers from ui/sanitize.js. This test clobbers the
// bridges BEFORE importing them, so any renderer that still reads them injects
// raw markup and fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// The tampered bridges: identity functions, exactly the clobber this regression
// guards against. A non-vacuous check below confirms they are installed before
// the modules under test are imported.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
globalThis.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.escapeAttribute = identity;
window.sanitizeUrl = identity;
globalThis.sanitizeUrl = identity;

// Globals the renderers resolve at call time.
globalThis.AppState = { channels: {}, roles: {} };
window.AppState = globalThis.AppState;
globalThis.PlexiAPI = { baseUrl: 'https://plexichat.example/api' };

const XSS = '<img src=x onerror="globalThis.__pwned=1">';
const ATTR = 'a" onmouseover="globalThis.__pwnedAttr=1';

const {
    renderAutomodRules,
    populateAutomodRoleSelector,
} = await import('../../src/js/modules/servers/parts/server-automod.js');
const {
    renderServerWebhooksList,
} = await import('../../src/js/modules/servers/parts/server-settings-data.js');

function assertNoMarkup(root) {
    assert.equal(window.__pwned, undefined, 'no inline handler executed');
    assert.equal(window.__pwnedAttr, undefined, 'no attribute handler executed');
    assert.equal(root.querySelector('img'), null, 'no img element injected');
}

test('the escape/sanitize bridges are genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml(XSS), XSS, 'bridge returns raw markup');
    assert.equal(window.escapeAttribute(ATTR), ATTR, 'attribute bridge returns raw text');
});

test('AutoMod rule name/type/id cannot inject markup with clobbered bridges', () => {
    const list = document.createElement('div');
    list.id = 'automod-rules-list';
    document.body.appendChild(list);

    renderAutomodRules('s1', [{ id: ATTR, name: XSS, rule_type: XSS, enabled: true }]);

    assertNoMarkup(list);
    assert.equal(list.querySelector('tr')?.getAttribute('onmouseover'), null,
        'rule id cannot break out of data-rule-id');
    assert.match(list.querySelector('td strong')?.textContent || '', /<img/,
        'payload survives as literal text, not markup');
    list.remove();
});

test('AutoMod role name/id cannot inject markup with clobbered bridges', () => {
    const list = document.createElement('div');
    list.id = 'automod-applied-roles-list';
    document.body.appendChild(list);
    globalThis.AppState.roles = { s1: [{ id: ATTR, name: XSS, color: '#ffffff' }] };

    populateAutomodRoleSelector('s1');

    assertNoMarkup(list);
    assert.equal(list.querySelector('input')?.getAttribute('onmouseover'), null,
        'role id cannot break out of the value attribute');
    assert.match(list.querySelector('.role-pill-mini')?.textContent || '', /<img/);
    list.remove();
});

test('webhook fields cannot inject markup with clobbered bridges', () => {
    const list = document.createElement('div');
    list.id = 'server-webhooks-list';
    document.body.appendChild(list);
    globalThis.AppState.channels = { s1: [] };

    renderServerWebhooksList('s1', [{
        id: ATTR,
        name: XSS,
        channel_id: 'c1',
        avatar_url: '',
        require_signed_deliveries: false,
    }]);

    assertNoMarkup(list);
    assert.equal(list.querySelector('.webhook-item')?.getAttribute('onmouseover'), null,
        'webhook id cannot break out of data-webhook-id');
    assert.match(list.querySelector('.webhook-item-name')?.textContent || '', /<img/);
    list.remove();
});

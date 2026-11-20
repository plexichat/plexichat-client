// Regression: the server role list rendered server-controlled role names and
// ids through the mutable `window.escapeHtml` / `window.escapeAttribute`
// bridges installed by ui/index.js. Those globals are plain writable
// properties: a page script, DOM-clobbering gadget or load-order race can
// replace them with identity functions, turning every role row into stored
// XSS. `renderRolesList` now uses static imports from ui/sanitize.js. This
// test clobbers the bridges BEFORE importing the module, so any renderer that
// still reads them injects raw markup and fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// Identity functions: the exact clobber the fix guards against. The first test
// below proves they are installed before the module under test is imported.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
globalThis.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.escapeAttribute = identity;

globalThis.AppState = { roles: {}, servers: [], channels: {} };
window.AppState = globalThis.AppState;
globalThis.PlexiAPI = { baseUrl: 'https://plexichat.example/api' };
window.renderSpinner = () => '';

const { renderRolesList, createRoleModal } =
    await import('../../src/js/modules/servers/parts/server-roles.js');

const XSS = '<img src=x onerror="globalThis.__rolePwned=1">';
const ATTR = 'a" onmouseover="globalThis.__roleAttrPwned=1';

function assertNoInjection(root) {
    assert.equal(window.__rolePwned, undefined, 'no inline handler executed from role name');
    assert.equal(window.__roleAttrPwned, undefined, 'no attribute handler executed from role id');
    assert.equal(root.querySelector('img'), null, 'no img element injected');
    for (const el of root.querySelectorAll('*')) {
        assert.equal(el.getAttribute('onmouseover'), null, 'no onmouseover attribute injected');
        assert.equal(el.getAttribute('onerror'), null, 'no onerror attribute injected');
    }
}

test('escape bridges are genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml(XSS), XSS, 'bridge returns raw markup');
    assert.equal(window.escapeAttribute(ATTR), ATTR, 'attribute bridge returns raw text');
});

test('server role name and id cannot inject markup with clobbered bridges', () => {
    const list = document.createElement('div');
    list.id = 'roles-list';
    document.body.appendChild(list);

    renderRolesList('s1', [{
        id: ATTR,
        name: XSS,
        color: '#ffffff',
        permissions: {},
    }]);

    assertNoInjection(list);
    assert.equal(list.querySelector('.role-item')?.getAttribute('onmouseover'), null,
        'role id cannot break out of data-role-id');
    assert.match(list.querySelector('.role-name')?.textContent || '', /<img/,
        'payload survives as literal text, not markup');
    assert.match(list.querySelector('.edit-role-btn')?.getAttribute('data-role-id') || '', /onmouseover/,
        'id survives as literal attribute text');
    list.remove();
});

test('permission catalog labels do not depend on the bridges either', () => {
    const modal = createRoleModal();
    assertNoInjection(modal);
    assert.equal(modal.querySelector('.perm-item')?.getAttribute('onmouseover'), null);
    modal.remove();
});

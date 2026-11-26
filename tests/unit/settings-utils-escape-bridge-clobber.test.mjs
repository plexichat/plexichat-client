// Regression: settings/utils.js used to derive `settingsEscapeHtml` and
// `settingsEscapeAttribute` from the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges. ui/index.js installs those as plain
// writable globals, so a page script or DOM clobbering that replaced them with
// identity functions before this module loaded silently turned every settings
// sink (2FA backup codes, passkey device fields, ...) into a stored-XSS
// vector. The old `typeof === 'function'` guard could not detect it because an
// identity function is still a function. The helpers now import the canonical
// escapers directly, so the bridge is no longer a trust boundary.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// Clobber BEFORE importing the module. Keep the bare globals in place too so
// the old guard would have passed and routed through the tampered bridge.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
globalThis.escapeHtml = identity;
window.escapeAttribute = identity;
globalThis.escapeAttribute = identity;

const { settingsEscapeHtml, settingsEscapeAttribute } = await import(
    '../../src/js/settings/utils.js'
);

const XSS = '<img src=x onerror="globalThis.__pwned=1">';
const ATTR = 'a" onmouseover="globalThis.__pwnedAttr=1';

test('bridge is genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml('<b>x</b>'), '<b>x</b>', 'bridge returns raw markup');
    assert.notEqual(settingsEscapeHtml, identity, 'helper does not alias the tampered bridge');
    assert.notEqual(settingsEscapeAttribute, identity, 'attribute helper does not alias it either');
});

test('settingsEscapeHtml escapes markup even with a clobbered bridge', () => {
    const out = settingsEscapeHtml(XSS);
    assert.doesNotMatch(out, /</, 'no literal angle bracket survives');
    assert.match(out, /&lt;img/);

    const div = document.createElement('div');
    div.innerHTML = `<span>${out}</span>`;
    assert.equal(div.querySelectorAll('img').length, 0, 'no element injected');
    assert.equal(globalThis.__pwned, undefined, 'no script executed');
});

test('settingsEscapeAttribute escapes quotes even with a clobbered bridge', () => {
    const out = settingsEscapeAttribute(ATTR);
    assert.doesNotMatch(out, /"/, 'quotes are encoded, cannot break out of an attribute');

    const div = document.createElement('div');
    div.innerHTML = `<span title="${out}">x</span>`;
    const span = div.querySelector('span');
    assert.equal(span.getAttribute('onmouseover'), null, 'no event handler injected');
    assert.equal(span.getAttribute('title'), ATTR, 'payload preserved as literal text');
    assert.equal(globalThis.__pwnedAttr, undefined);
});

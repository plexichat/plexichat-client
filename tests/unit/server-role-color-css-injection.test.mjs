// A role's colour is server-controlled and was interpolated into a style
// attribute with only HTML escaping. HTML escaping does not stop CSS
// injection: `red;background-image:url(...)` adds arbitrary declarations.
// Only a strict #RRGGBB value may reach the attribute, matching the AutoMod
// role selector's allowlist.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.AppState = { roles: {} };

const { renderRolesList } = await import(
    '../../src/js/modules/servers/parts/server-roles.js'
);

const INJECTION = 'red;background-image:url(https://evil.example/track)';

function resetGlobals() {
    globalThis.window = window;
    globalThis.document = window.document;
    window.escapeHtml = sanitize.escapeHtml;
    window.escapeAttribute = sanitize.escapeAttribute;
    globalThis.AppState = { roles: {} };
}

test('valid hex role colours still render, injected CSS is dropped', () => {
    resetGlobals();
    document.body.innerHTML = '<div id="roles-list"></div>';

    renderRolesList('srv-1', [
        { id: 'r1', name: 'Admin', color: '#ff0000', permissions: { 'server.manage': true } },
        { id: 'r2', name: 'Evil', color: INJECTION, permissions: {} },
    ]);

    const list = document.getElementById('roles-list');
    const dots = list.querySelectorAll('.role-dot');
    assert.equal(dots.length, 2);

    const validStyle = dots[0].getAttribute('style') || '';
    assert.ok(validStyle.includes('#ff0000'), `valid colour preserved: ${validStyle}`);

    const evilStyle = dots[1].getAttribute('style') || '';
    assert.ok(!evilStyle.includes('background'), `no CSS injection: ${evilStyle}`);
    assert.ok(!evilStyle.includes('url('), `no CSS injection: ${evilStyle}`);
    assert.equal(evilStyle, '', 'invalid colour produces no inline style at all');

    const nameStyles = Array.from(list.querySelectorAll('.role-name'))
        .map((el) => el.getAttribute('style') || '');
    assert.equal(nameStyles.length, 2,
        'one role-name element per rendered role, so the clean-style check below is not vacuous');
    assert.ok(nameStyles.every((s) => !s.includes('background')), 'role names stay clean');
    assert.ok(list.textContent.includes('Admin') && list.textContent.includes('Evil'),
        'legitimate role names still render');
});

test('role colour must be a string and exactly six hex digits', () => {
    resetGlobals();
    document.body.innerHTML = '<div id="roles-list"></div>';

    renderRolesList('srv-1', [
        { id: 'r1', name: 'Short', color: '#fff', permissions: {} },
        { id: 'r2', name: 'Upper', color: '#AABBCC', permissions: {} },
        { id: 'r3', name: 'Numeric', color: 123, permissions: {} },
    ]);

    const dots = document.querySelectorAll('#roles-list .role-dot');
    assert.equal(dots.length, 3);
    assert.equal(dots[0].getAttribute('style') || '', '', '3-digit hex rejected');
    assert.ok((dots[1].getAttribute('style') || '').includes('#AABBCC'), '6-digit hex accepted');
    assert.equal(dots[2].getAttribute('style') || '', '', 'non-string colour rejected');
});

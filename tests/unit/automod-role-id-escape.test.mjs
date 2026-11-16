// The automod role selector interpolated role.id straight into a value=""
// attribute. A hostile id from the server could break out of the attribute and
// inject markup. It must be attribute-escaped; role names/colors are already
// handled.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;

globalThis.AppState = {
    roles: {
        'srv-1': [
            { id: '"><img src=x onerror="window.__pwned=1">', name: 'Evil', color: '#ff0000' },
            { id: '12345', name: 'Normal', color: '#00ff00' },
        ],
    },
};

const { populateAutomodRoleSelector } = await import(
    '../../src/js/modules/servers/parts/server-automod.js'
);

test('automod role ids are attribute-escaped, names still render', () => {
    document.body.innerHTML = '<div id="automod-applied-roles-list"></div>';
    populateAutomodRoleSelector('srv-1');

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const list = document.getElementById('automod-applied-roles-list');
    // Assert on the DOM, not on serialized innerHTML: the serializer leaves <
    // and > raw inside an attribute value, so a hostile id that is correctly
    // escaped still contains the literal text "<img" there.
    assert.equal(list.querySelector('img'), null, 'payload must not become an element');
    const checkboxes = list.querySelectorAll('input.automod-role-check');
    assert.equal(checkboxes.length, 2, 'every role still renders as a checkbox');
    assert.equal(
        checkboxes[0].value,
        '"><img src=x onerror="window.__pwned=1">',
        'hostile id survives as the checkbox value',
    );
    assert.ok(list.innerHTML.includes('Normal'), 'legitimate role still renders');
});

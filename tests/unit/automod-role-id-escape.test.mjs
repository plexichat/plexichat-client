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
    // Re-assert globals at run time: node:test may share a process with other
    // unit files that replace these globals during their own module load.
    globalThis.window = window;
    globalThis.document = window.document;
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
    document.body.innerHTML = '<div id="automod-applied-roles-list"></div>';
    populateAutomodRoleSelector('srv-1');

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const html = String(document.getElementById('automod-applied-roles-list').innerHTML);
    // happy-dom may re-serialize `<` inside quoted attributes literally; the
    // escaped quotes keep the payload in the attribute, so assert on the DOM.
    assert.equal(document.querySelectorAll('img').length, 0,
        'payload must not become a real element');
    assert.ok(html.includes('&quot;'), 'quote characters escaped');
    assert.ok(html.includes('Normal'), 'legitimate role still renders');
});

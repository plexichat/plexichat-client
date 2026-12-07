import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

window.escapeHtml = (value) =>
    String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
window.escapeAttribute = (value) => window.escapeHtml(value).replace(/"/g, '&quot;');

const { renderAutomodRules } = await import(
    '../../src/js/modules/servers/parts/server-automod.js'
);

const RULES = [
    { id: '1', name: 'Slurs', rule_type: 'keyword', enabled: true },
    { id: '2', name: 'Raid', rule_type: 'message_spam', enabled: false },
];

/** Scalar/boolean probe: does <table> expose an accessible name? No DOM deep-diff. */
function tableIsNamed(table) {
    if (!table) return false;
    const label = (table.getAttribute('aria-label') || '').trim();
    const labelledBy = (table.getAttribute('aria-labelledby') || '').trim();
    const caption = (table.querySelector('caption')?.textContent || '').trim();
    return Boolean(label || labelledBy || caption);
}

test('automod rules table has an accessible name', () => {
    document.body.innerHTML = '<div id="automod-rules-list"></div>';
    renderAutomodRules('42', RULES);

    const list = document.getElementById('automod-rules-list');
    const table = list.querySelector('table');
    assert.ok(Boolean(table), 'the rules list must render a table');
    assert.ok(
        tableIsNamed(table),
        'the automod rules table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );

    const headers = Array.from(table.querySelectorAll('thead th'));
    assert.equal(headers.length, 4, 'the rules table must expose four column headers');
    assert.ok(
        headers.every((th) => th.getAttribute('scope') === 'col'),
        'every column header in the rules table must declare scope="col"',
    );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installSharingPanels } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels-sharing.js'
);

/** Scalar/boolean probe: does <table> expose an accessible name? No DOM deep-diff. */
function tableIsNamed(table) {
    if (!table) return false;
    const label = (table.getAttribute('aria-label') || '').trim();
    const labelledBy = (table.getAttribute('aria-labelledby') || '').trim();
    const caption = (table.querySelector('caption')?.textContent || '').trim();
    return Boolean(label || labelledBy || caption);
}

test('PlexiSum workspace data table has an accessible name', () => {
    const api = { trapFocus: () => () => {}, setStatus: () => {} };
    const state = { grants: [], ranges: [], workbookId: 'test-workbook' };
    installSharingPanels({ state, root: document.body, api });
    const grid = [['h1', 'h2'], ['a', 'b']];
    const table = api.renderTable(grid);
    assert.ok(Boolean(table), 'renderTable must return a real table');
    assert.equal(table.tagName, 'TABLE', 'renderTable must return a real <table> element');
    assert.equal(table.className, 'plexisum-data-table');
    assert.ok(
        tableIsNamed(table),
        'the workspace data table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );
    assert.equal(table.getAttribute('aria-label'), 'Data table');
});

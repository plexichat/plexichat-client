import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installSharingPanels } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels-sharing.js'
);

/** Attribute-only probe: header cells must be real column headers. No DOM deep-diff. */
const api = { trapFocus: () => () => {}, setStatus: () => {} };
const state = { grants: [], ranges: [], workbookId: 'scope-test' };
installSharingPanels({ state, root: document.body, api });

function render(grid) {
    return api.renderTable(grid);
}

test('PlexiSum workspace data table header cells are column-scoped', () => {
    const grid = [['h1', 'h2', 'h3'], ['a', 'b', 'c'], ['d', 'e', 'f']];
    const table = render(grid);
    assert.equal(table.tagName, 'TABLE');
    const headers = table.querySelectorAll('thead th');
    assert.equal(headers.length, 3, 'first row becomes the header row');
    assert.equal(
        table.querySelectorAll('thead th[scope="col"]').length, 3,
        'every header cell declares scope="col"',
    );
    for (const th of headers) {
        assert.equal(th.getAttribute('scope'), 'col');
        assert.ok(th.textContent.trim().length > 0, 'header keeps its visible label');
    }
});

test('PlexiSum workspace data table uses real th semantics, not a visual cue', () => {
    const table = render([['Name', 'Value'], ['x', '1']]);
    const th = table.querySelector('thead th');
    assert.equal(th.tagName, 'TH');
    assert.equal(th.getAttribute('scope'), 'col');
    assert.equal(table.querySelector('tbody th[scope="col"]'), null, 'only the header row is column-scoped');
    assert.equal(table.querySelectorAll('tbody td').length, 2, 'data cells remain plain td elements');
    assert.equal(table.getAttribute('aria-label'), 'Data table', 'accessible name is preserved');
});

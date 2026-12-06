import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    installSharingPanels,
    permissionMatrixModel,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js');

function openMatrix() {
    const api = {
        trapFocus: () => () => {},
        setStatus: () => {},
    };
    const state = { grants: [], ranges: [], workbookId: 'test-workbook' };
    installSharingPanels({ state, root: document.body, api });
    api.openPermissionMatrixPanel();
    return document.body.querySelector('table.plexisum-permission-table');
}

test('permission matrix table has an accessible name', () => {
    const table = openMatrix();
    assert.ok(Boolean(table), 'the matrix must render a real table');
    const label = table.getAttribute('aria-label');
    const labelledBy = table.getAttribute('aria-labelledby');
    const caption = table.querySelector('caption');
    const accessibleName = (label || caption?.textContent || labelledBy || '').trim();
    assert.ok(accessibleName.length > 0, 'permission matrix table must have an accessible name');
});

test('permission matrix table exposes row/column header semantics', () => {
    const table = openMatrix();
    const model = permissionMatrixModel([], []);
    assert.equal(table.querySelectorAll('thead th[scope="col"]').length, model.actions.length + 1);
    assert.equal(table.querySelectorAll('tbody th[scope="row"]').length, model.rows.length);
});

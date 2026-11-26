import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    PERMISSION_MATRIX,
    SHARE_TIERS,
    renderPermissionMatrix,
} = await import('../../src/js/suite/apps/plexistash/sharing.js');

test('permission matrix table has an accessible name and row/column header semantics', () => {
    const matrix = renderPermissionMatrix(['preview']);
    const table = matrix.querySelector('table');
    assert.ok(Boolean(table), 'the matrix must render a real table');

    const caption = table.querySelector('caption');
    const labelledBy = table.getAttribute('aria-labelledby');
    const label = table.getAttribute('aria-label');
    const accessibleName = (label || caption?.textContent || labelledBy || '').trim();
    assert.ok(accessibleName.length > 0, 'permission matrix table must have an accessible name');

    assert.equal(table.querySelectorAll('thead th[scope="col"]').length, SHARE_TIERS.length + 1);
    assert.equal(table.querySelectorAll('tbody th[scope="row"]').length, PERMISSION_MATRIX.length);
});

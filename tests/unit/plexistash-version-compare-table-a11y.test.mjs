import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { buildVersionComparison, renderVersionCompare } = await import('../../src/js/suite/apps/plexistash/versions.js');

test('version comparison table has an accessible name and row/column header semantics', () => {
    const before = { id: 1, content_type: 'text/plain' };
    const after = { id: 2, content_type: 'image/png' };
    const node = renderVersionCompare({ before, after });
    const table = node.querySelector('table');
    assert.ok(Boolean(table), 'the comparison must render a real table');

    const label = table.getAttribute('aria-label');
    const labelledBy = table.getAttribute('aria-labelledby');
    const caption = table.querySelector('caption');
    const accessibleName = (label || caption?.textContent || labelledBy || '').trim();
    assert.ok(accessibleName.length > 0, 'version comparison table must have an accessible name');

    assert.equal(table.querySelectorAll('thead th[scope="col"]').length, 3);
    assert.equal(
        table.querySelectorAll('tbody th[scope="row"]').length,
        buildVersionComparison(before, after).length,
    );
});

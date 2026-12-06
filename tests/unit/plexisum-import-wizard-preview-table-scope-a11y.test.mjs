import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { renderImportWizard } = await import('../../src/js/suite/apps/plexisum/workspace/io.js');

const rows = [['Item', 'Qty'], ['Widget', '10'], ['Gadget', '20']];

function wizard() {
    return renderImportWizard({ rows, headerRow: true, onApply: () => {}, onCancel: () => {} });
}

test('PlexiSum import-mapping preview headers expose column-header scope', () => {
    const dialog = wizard();
    const table = dialog.querySelector('.piw-preview-table');
    assert.ok(table, 'import-mapping preview table renders');
    const headers = table.querySelectorAll('thead th');
    assert.equal(headers.length, 2, 'one header cell per source column');
    assert.equal(table.querySelectorAll('thead th[scope="col"]').length, 2, 'every preview header is a column header');
    for (const th of headers) {
        assert.equal(th.getAttribute('scope'), 'col');
        assert.ok(th.textContent.trim().length > 0, 'header keeps its visible label');
    }
});

test('import-mapping preview scope uses real th semantics, not a visual cue', () => {
    const dialog = wizard();
    const th = dialog.querySelector('.piw-preview-table thead th');
    assert.equal(th.tagName, 'TH');
    assert.equal(th.getAttribute('scope'), 'col');
    assert.equal(dialog.querySelector('.piw-preview-table tbody th[scope="col"]'), null, 'only the header row is column-scoped');
});

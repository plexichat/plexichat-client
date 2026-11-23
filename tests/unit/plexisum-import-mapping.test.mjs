import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    normalizeValue,
    openImportMappingDialog,
    parseDelimited,
    transformDelimited,
} from '../../src/js/suite/apps/plexisum/local-viewer/ui-import-mapping.js';

test('parseDelimited detects semicolon/quoted sources and previews rows', () => {
    const parsed = parseDelimited('name;note;amount\n"Doe, Jane";"a ""quote""";12.5\nroe;plain;7');
    assert.equal(parsed.delimiter, ';');
    assert.equal(parsed.rowCount, 3);
    assert.deepEqual(parsed.headers.slice(0, 3), ['name', 'note', 'amount']);
    assert.equal(parsed.rows[1][0], 'Doe, Jane');
    assert.equal(parsed.rows[1][1], 'a "quote"');
});

test('normalizeValue coerces number and date columns but keeps text verbatim', () => {
    assert.equal(normalizeValue(' 1,250 ', 'number'), '1250');
    assert.equal(normalizeValue('n/a', 'number'), 'n/a');
    assert.equal(normalizeValue('2024-03-09', 'date'), '2024-03-09');
    assert.equal(normalizeValue('not a date', 'date'), 'not a date');
    assert.equal(normalizeValue('  padded  ', 'text'), '  padded  ');
});

test('transformDelimited drops skipped columns and rewrites types', () => {
    const source = 'name,amount,date\nDoe,12.5,2024-03-09\nRoe,7,2024-03-10\n';
    const result = transformDelimited(source, [
        { action: 'import', type: 'text' },
        { action: 'import', type: 'number' },
        { action: 'skip', type: 'auto' },
    ], { includeHeader: true });
    assert.equal(result, 'name,amount\nDoe,12.5\nRoe,7\n');
});

test('transformDelimited can omit the header row and returns empty for all-skipped', () => {
    const source = 'a,b\n1,2\n3,4\n';
    const noHeader = transformDelimited(source, [
        { action: 'import' }, { action: 'import' },
    ], { includeHeader: false });
    assert.equal(noHeader, '1,2\n3,4\n');
    assert.equal(transformDelimited(source, [
        { action: 'skip' }, { action: 'skip' },
    ]), '');
});

test('import mapping dialog returns the chosen mapping and restores focus', async () => {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    const invoker = window.document.createElement('button');
    window.document.body.appendChild(invoker);
    invoker.focus();

    const promise = openImportMappingDialog({
        doc: window.document,
        fileName: '含 spaces.csv',
        kind: 'csv',
        preview: {
            headers: ['name', 'amount'],
            rows: [['Doe', '12.5'], ['Roe', '7']],
            rowCount: 3,
        },
    });
    const overlay = window.document.querySelector('.plexisum-import-dialog-overlay');
    assert.ok(overlay, 'the mapping dialog is mounted');
    const panel = overlay.querySelector('[role="dialog"]');
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.match(panel.querySelector('.plexisum-import-dialog-title').textContent, /含 spaces\.csv/);
    assert.equal(panel.querySelectorAll('.plexisum-mapping-table select').length, 2);

    const selects = panel.querySelectorAll('select');
    selects[0].value = 'import:text';
    selects[1].value = 'skip:skip';
    const buttons = Array.from(panel.querySelectorAll('button'));
    const importButton = buttons.find((b) => b.textContent.includes('Import columns'));
    importButton.click();

    const result = await promise;
    assert.deepEqual(result.mapping, [
        { action: 'import', type: 'text' },
        { action: 'skip', type: 'skip' },
    ]);
    assert.equal(result.includeHeader, true);
    assert.equal(window.document.querySelector('.plexisum-import-dialog-overlay'), null);
    assert.equal(window.document.activeElement, invoker, 'focus returns to the invoking control');
});

test('import mapping dialog Escape cancels the import', async () => {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    const promise = openImportMappingDialog({
        doc: window.document,
        kind: 'xlsx',
        preview: { headers: ['A'], rows: [], rowCount: 0 },
    });
    const panel = window.document.querySelector('[role="dialog"]');
    panel.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(await promise, null);
});

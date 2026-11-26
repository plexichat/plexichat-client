import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderSearchReplacePanel } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/search-replace.js'
);

/** Scalar/boolean probe: does <table> expose an accessible name? No DOM deep-diff. */
function tableIsNamed(table) {
    if (!table) return false;
    const label = (table.getAttribute('aria-label') || '').trim();
    const labelledBy = (table.getAttribute('aria-labelledby') || '').trim();
    const caption = (table.querySelector('caption')?.textContent || '').trim();
    return Boolean(label || labelledBy || caption);
}

test('find and replace preview data table has an accessible name', () => {
    const panel = renderSearchReplacePanel({ sheets: [], activeSheetId: null });
    const tables = panel.querySelectorAll('table');
    assert.equal(tables.length, 1, 'the panel renders exactly one preview data table');
    assert.ok(
        tableIsNamed(tables[0]),
        'the find-and-replace preview table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );
});

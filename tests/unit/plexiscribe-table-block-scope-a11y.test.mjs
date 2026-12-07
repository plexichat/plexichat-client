// A11y regression (WCAG 1.3.1 / 1.3.2): tables inserted into PlexiScribe are
// authored with a scoped header row (<th scope="col">Header</th>), but the
// editor's buildTableBlockEl() renderer emitted every cell as a bare <td> and
// left the <table> unnamed. Reopening a document therefore dropped both the
// column-header semantics and the accessible name. Scalar/attribute assertions
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createEditor } = await import('../../src/js/plexiscribe/editor.js');

function renderTable(rows) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    createEditor(container, {
        blocks: [{ id: 'tbl', type: 'table', rows, styles: {} }],
    });
    const table = container.querySelector('table.plexiscribe-table-block');
    assert.ok(table, 'the table block renders as a real <table>');
    assert.equal(table.tagName, 'TABLE');
    return table;
}

test('rendered PlexiScribe table block exposes an accessible name', () => {
    const table = renderTable([['Name', 'Value'], ['a', '1']]);
    const label = (table.getAttribute('aria-label') || '').trim();
    const labelledBy = (table.getAttribute('aria-labelledby') || '').trim();
    const caption = (table.querySelector('caption')?.textContent || '').trim();
    assert.ok(
        label || labelledBy || caption,
        'rendered table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );
});

test('rendered PlexiScribe table block uses scoped column headers', () => {
    const table = renderTable([['Name', 'Value'], ['a', '1'], ['b', '2']]);
    const rows = [...table.querySelectorAll('tr')];
    assert.equal(rows.length, 3, 'all authored rows are rendered');

    const headers = [...rows[0].querySelectorAll('th')];
    assert.equal(headers.length, 2, 'the first row becomes the header row');
    for (const th of headers) {
        assert.equal(th.getAttribute('scope'), 'col', 'every header cell declares scope="col"');
        assert.ok(th.textContent.trim().length > 0, 'header keeps its visible label');
    }
    for (const tr of rows.slice(1)) {
        assert.equal(tr.querySelectorAll('th').length, 0, 'data rows keep plain td cells');
        assert.equal(tr.querySelectorAll('td').length, 2, 'data cells remain td elements');
    }
});

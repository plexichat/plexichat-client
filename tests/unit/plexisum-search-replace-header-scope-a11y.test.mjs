// Accessibility regression (WCAG 1.3.1): the PlexiSum find-and-replace
// preview table created its <th> header cells without a scope attribute,
// leaving header-to-cell associations ambiguous for screen readers. This
// asserts scalar/attribute values only — no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderSearchReplacePanel, buildMatcher } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/search-replace.js'
);

const MATCH = {
    sheetId: 's1',
    sheetName: 'Sheet1',
    row: 0,
    column: 0,
    address: 'A1',
    value: 'alpha alpha',
    matches: [{ start: 0, end: 5, text: 'alpha' }],
};

test('find-and-replace preview headers declare scope="col"', () => {
    const panel = renderSearchReplacePanel({ sheets: [], activeSheetId: null });
    panel.setMatches([MATCH], buildMatcher({ text: 'alpha' }));

    const table = panel.querySelector('.psch-preview-table');
    assert.ok(table, 'the preview table must be present');

    const headers = table.querySelectorAll('thead th');
    assert.equal(headers.length, 3, 'the preview renders three column headers');
    assert.equal(headers[0].textContent, 'Cell', 'first header label is Cell');
    assert.equal(headers[1].textContent, 'Before', 'second header label is Before');
    assert.equal(headers[2].textContent, 'After', 'third header label is After');
    for (let i = 0; i < headers.length; i += 1) {
        assert.equal(
            headers[i].getAttribute('scope'),
            'col',
            `preview header "${headers[i].textContent}" must declare scope="col"`,
        );
    }
});

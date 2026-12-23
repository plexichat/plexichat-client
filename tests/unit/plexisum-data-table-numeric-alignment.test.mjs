/**
 * Numeric columns in the shared PlexiSum data table must read as numbers.
 *
 * renderTable() (panels-sharing.js) is the single renderer behind the
 * data-table, sort/filter, pivot, what-if, print and conditional-format
 * preview panels. Every cell was emitted as an unclassified td, so a column
 * of figures rendered left-aligned with proportional digits: the decimal
 * points never line up and the columns cannot be scanned. Classify a numeric
 * column at render time and let CSS right-align it with tabular figures.
 *
 * Scalar/attribute assertions only - no DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installSharingPanels } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels-sharing.js'
);

const api = { trapFocus: () => () => {}, setStatus: () => {} };
const state = { grants: [], ranges: [], workbookId: 'numeric-alignment-test' };
installSharingPanels({ state, root: document.body, api });

/** class names of every cell in one column, header row included */
function columnClasses(table, index) {
    return [...table.querySelectorAll(`tr > *:nth-child(${index + 1})`)]
        .map((cell) => cell.className);
}

test('a fully numeric column is marked on its header and every data cell', () => {
    const table = api.renderTable([
        ['Region', 'Units', 'Revenue'],
        ['North', '1,240', '$12,480.00'],
        ['South', '989', '-$3.50'],
        ['East', '87,654', '4.2%'],
    ]);
    assert.deepEqual(columnClasses(table, 1), ['is-numeric', 'is-numeric', 'is-numeric', 'is-numeric']);
    assert.deepEqual(columnClasses(table, 2), ['is-numeric', 'is-numeric', 'is-numeric', 'is-numeric']);
});

test('a text column is never marked numeric', () => {
    const table = api.renderTable([['Region', 'Units'], ['North', '1,240'], ['South', '989']]);
    assert.deepEqual(columnClasses(table, 0), ['', '', '']);
});

test('one non-numeric value disqualifies the whole column', () => {
    const table = api.renderTable([['Item', 'Value'], ['a', '12'], ['b', 'n/a'], ['c', '7']]);
    assert.deepEqual(columnClasses(table, 1), ['', '', '', '']);
});

test('empty cells do not disqualify a numeric column', () => {
    const table = api.renderTable([['Item', 'Value'], ['a', '12'], ['b', ''], ['c', '7.5']]);
    assert.deepEqual(columnClasses(table, 1), ['is-numeric', 'is-numeric', 'is-numeric', 'is-numeric']);
});

test('a header-only grid has no numeric column and keeps its header semantics', () => {
    const table = api.renderTable([['Name', 'Count']]);
    assert.deepEqual(columnClasses(table, 0), ['']);
    assert.deepEqual(columnClasses(table, 1), ['']);
    assert.equal(table.querySelectorAll('thead th[scope="col"]').length, 2);
});

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body for an exact selector, brace-balanced. */
function ruleBody(source, selector) {
    const marker = selector + ' {';
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced CSS block: ${selector}`);
}

test('marked cells right-align with tabular figures', () => {
    const rule = ruleBody(css, '.plexisum-data-table th.is-numeric,\n.plexisum-data-table td.is-numeric');
    assert.match(rule, /text-align:\s*right\s*;/);
    assert.match(rule, /font-variant-numeric:\s*tabular-nums\s*;/);
});

test('unmarked cells keep the committed left alignment (non-vacuity)', () => {
    const base = ruleBody(css, '.plexisum-data-table th,\n.plexisum-data-table td');
    assert.match(base, /text-align:\s*left\s*;/);
    assert.doesNotMatch(base, /font-variant-numeric/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { computeSelectionStats, createStatsStrip, formatStatNumber } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/selection-stats.js'
);
const { installStatus } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/status.js'
);
const { cellKey } = await import('../../src/js/suite/apps/plexisum/sheet-coords.js');

const bounds = { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 1 };

test('selection stats count populated cells and ignore text/blanks in sum', () => {
    const cells = new Map([
        ['0:0', { value: 10, value_type: 'number' }],
        ['0:1', { value: 'label', value_type: 'text' }],
        ['1:0', { value: 20, value_type: 'number' }],
        ['1:1', { value: '', value_type: 'blank' }],
        ['2:0', { value_type: 'formula', formula: 'A1+A3', computed: 30 }],
    ]);
    const stats = computeSelectionStats(cells, bounds);
    assert.equal(stats.count, 4, 'text is counted, blank is not');
    assert.equal(stats.numericCount, 3, 'computed formula values count as numbers');
    assert.equal(stats.sum, 60);
    assert.equal(stats.average, 20);
    assert.equal(stats.min, 10);
    assert.equal(stats.max, 30);
});

test('selection stats avoid float noise and handle an empty selection', () => {
    const cells = new Map([
        ['0:0', { value: 0.1, value_type: 'number' }],
        ['0:1', { value: 0.2, value_type: 'number' }],
    ]);
    const stats = computeSelectionStats(cells, bounds);
    assert.equal(stats.sum, 0.3);
    assert.equal(stats.average, 0.15);
    const empty = computeSelectionStats(new Map(), bounds);
    assert.equal(empty.count, 0);
    assert.equal(empty.average, null);
    assert.equal(formatStatNumber(null), '—');
});

test('stats strip is a polite live region with count/sum/average and an a11y label', () => {
    const strip = createStatsStrip(window.document);
    assert.equal(strip.getAttribute('role'), 'status');
    assert.equal(strip.getAttribute('aria-live'), 'polite');
    strip.update({ count: 4, sum: 42, average: 10.5 }, 'A1:B2');
    assert.equal(strip.querySelector('.psst-range').textContent, 'A1:B2');
    assert.equal(strip.querySelector('.psst-count').textContent, 'Count: 4');
    assert.equal(strip.querySelector('.psst-sum').textContent, 'Sum: 42');
    assert.equal(strip.querySelector('.psst-average').textContent, 'Average: 10.5');
    assert.match(strip.ariaText, /A1:B2.*4 cells.*Sum 42.*Average 10\.5/);
});

test('installStatus updates the strip from the local viewer cell map', () => {
    const root = window.document.createElement('section');
    window.document.body.appendChild(root);
    const state = {
        disposed: false,
        cells: new Map([
            [cellKey(0, 0), { value: 5, value_type: 'number' }],
            [cellKey(0, 1), { value: 15, value_type: 'number' }],
        ]),
    };
    const api = {
        rangeBounds: () => ({ rowStart: 0, rowEnd: 0, columnStart: 0, columnEnd: 1 }),
    };
    const strip = installStatus({ state, root, api });
    assert.ok(root.lastElementChild === strip);
    api.updateSelectionStats();
    assert.equal(strip.querySelector('.psst-count').textContent, 'Count: 2');
    assert.equal(strip.querySelector('.psst-sum').textContent, 'Sum: 20');
    assert.equal(strip.querySelector('.psst-average').textContent, 'Average: 10');
    assert.equal(strip.querySelector('.psst-range').textContent, 'A1:B1');
});

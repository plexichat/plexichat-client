import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};
window.renderSpinner = () => document.createElement('div');

const { installGrid } = await import('../../src/js/suite/apps/plexisum/workspace/grid.js');
const { buildFillSeries } = await import('../../src/js/suite/apps/plexisum/workspace/helpers.js');

function makeHarness(seed = []) {
    const calls = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20,
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
    };
    for (const [row, column, cell] of seed) {
        state.cells.set(row * 16384 + column, cell);
    }
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {},
    };
    const root = document.createElement('div');
    const gridHostEl = document.createElement('div');
    gridHostEl.getBoundingClientRect = () => ({ left: 100, top: 50, width: 800, height: 600 });
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    api.applyCellValues = (entries, options) => { calls.push(['fill', entries, options]); };
    return { state, api, calls, gridHostEl };
}

function point(row, column) {
    return { clientX: 100 + 48 + column * 96 + 10, clientY: 50 + 24 + row * 24 + 10 };
}

function dragFill(h, from, to) {
    const handle = h.gridHostEl.querySelector('.plexisum-fill-handle');
    const start = point(from[0], from[1]);
    handle.dispatchEvent(new window.MouseEvent('mousedown', {
        bubbles: true, cancelable: true, button: 0, clientX: start.clientX, clientY: start.clientY,
    }));
    const end = point(to[0], to[1]);
    document.dispatchEvent(new window.MouseEvent('mousemove', {
        bubbles: true, clientX: end.clientX, clientY: end.clientY,
    }));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    return h.calls.find((entry) => entry[0] === 'fill');
}

const text = (value) => ({ value_type: 'text', value });
const formula = (value) => ({ value_type: 'formula', formula: value, computed: 42 });

// ── buildFillSeries: dates ──────────────────────────────────────────────────

test('buildFillSeries advances an ISO date series by the seed step', () => {
    assert.deepEqual(buildFillSeries(['2024-01-01', '2024-01-02'], 3), [
        '2024-01-03', '2024-01-04', '2024-01-05',
    ]);
});

test('buildFillSeries advances a single date by one day', () => {
    assert.deepEqual(buildFillSeries(['2024-06-10'], 2), ['2024-06-11', '2024-06-12']);
});

test('buildFillSeries rolls dates across month and year boundaries', () => {
    assert.deepEqual(buildFillSeries(['1/31/2024'], 3), ['2/1/2024', '2/2/2024', '2/3/2024']);
    assert.deepEqual(buildFillSeries(['2024-12-30'], 3), ['2024-12-31', '2025-01-01', '2025-01-02']);
});

test('buildFillSeries honours a multi-day step from two dates', () => {
    assert.deepEqual(buildFillSeries(['2024-01-01', '2024-01-03'], 2), ['2024-01-05', '2024-01-07']);
});

test('buildFillSeries rejects invalid dates and preserves plain text', () => {
    assert.deepEqual(buildFillSeries(['2024-02-31'], 2), ['2024-02-31', '2024-02-31']);
    assert.deepEqual(buildFillSeries(['hello'], 2), ['hello', 'hello']);
});

// ── buildFillSeries: relative formula references ───────────────────────────

test('buildFillSeries shifts a relative reference down by default', () => {
    assert.deepEqual(buildFillSeries(['=A1'], 3, { direction: 'down' }), [
        '=A2', '=A3', '=A4',
    ]);
});

test('buildFillSeries continues a relative reference from two formulas', () => {
    assert.deepEqual(buildFillSeries(['=A1', '=A2'], 3, { direction: 'down' }), [
        '=A3', '=A4', '=A5',
    ]);
});

test('buildFillSeries shifts columns for a horizontal fill', () => {
    assert.deepEqual(buildFillSeries(['=A1'], 3, { direction: 'right' }), [
        '=B1', '=C1', '=D1',
    ]);
});

test('buildFillSeries preserves absolute and mixed reference markers', () => {
    assert.deepEqual(buildFillSeries(['=$A$1+$B2+C$3'], 2, { direction: 'down' }), [
        '=$A$1+$B3+C$3', '=$A$1+$B4+C$3',
    ]);
});

test('buildFillSeries shifts references inside ranges and sheet-qualified refs', () => {
    assert.deepEqual(buildFillSeries(['=SUM(Sheet2!A1:B2)'], 2, { direction: 'down' }), [
        '=SUM(Sheet2!A2:B3)', '=SUM(Sheet2!A3:B4)',
    ]);
});

test('buildFillSeries does not mistake functions for cell references', () => {
    assert.deepEqual(buildFillSeries(['=LOG10(A1)'], 2, { direction: 'down' }), [
        '=LOG10(A2)', '=LOG10(A3)',
    ]);
});

// ── Fill-handle integration ─────────────────────────────────────────────────

test('dragging the handle over date cells writes an incremented date series', () => {
    const h = makeHarness([[0, 0, text('2024-01-01')], [1, 0, text('2024-01-02')]]);
    h.api.selectRange(0, 0, 1, 0);
    const fill = dragFill(h, [1, 0], [4, 0]);
    assert.ok(fill, 'a fill should be applied');
    assert.deepEqual(fill[1].map((cell) => cell.value), ['2024-01-03', '2024-01-04', '2024-01-05']);
    assert.deepEqual(fill[2], { literal: true });
});

test('dragging the handle over formulas writes shifted formulas, not computed values', () => {
    const h = makeHarness([[0, 0, formula('A1')], [1, 0, formula('A2')]]);
    h.api.selectRange(0, 0, 1, 0);
    const fill = dragFill(h, [1, 0], [4, 0]);
    assert.ok(fill, 'a fill should be applied');
    assert.deepEqual(fill[1].map((cell) => cell.value), ['=A3', '=A4', '=A5']);
    assert.deepEqual(fill[2], { literal: false });
});

test('filling formulas to the right shifts columns', () => {
    const h = makeHarness([[0, 0, formula('A1')], [0, 1, formula('B1')]]);
    h.api.selectRange(0, 0, 0, 1);
    const fill = dragFill(h, [0, 1], [0, 3]);
    assert.deepEqual(fill[1].map((cell) => cell.value), ['=C1', '=D1']);
    assert.deepEqual(fill[2], { literal: false });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

// Set up just enough browser surface for installGrid() to wire its listeners.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};
window.renderSpinner = () => document.createElement('div');

const { installGrid } = await import('../../src/js/suite/apps/plexisum/workspace/grid.js');

function makeHarness(seed = []) {
    const calls = [];
    const state = {
        cells: new Map(),
        rowCount: 60,
        columnCount: 20,
        selectedRow: 0,
        selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0,
        activeSheetId: null,
        busy: false,
        canEdit: true,
        readOnlyRanges: [],
    };
    for (const [row, column, cell] of seed) {
        state.cells.set(row * 16384 + column, cell || { value_type: 'number', value: 1 });
    }
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        parseCellKey: (key) => ({ row: Math.floor(key / 16384), column: key % 16384 }),
        selectCell: (row, column) => {
            state.selectedRow = row;
            state.selectedColumn = column;
            calls.push([row, column]);
        },
        setBusy() {},
        setStatus() {},
    };
    const element = () => document.createElement('div');
    const ctx = {
        state,
        api,
        root: element(),
        revision: element(),
        formulaBar: element(),
        columnHeaders: element(),
        sheetTabs: element(),
        gridHostEl: element(),
        statusEl: element(),
        gridLoading: element(),
        live: {},
    };
    installGrid(ctx);
    return { state, api, calls, ctx };
}

function key(name, extra = {}) {
    let prevented = false;
    return {
        key: name,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        preventDefault() { prevented = true; },
        wasPrevented: () => prevented,
        ...extra,
    };
}

test('arrow keys move the active cell one step and update the range', () => {
    const h = makeHarness();
    const event = key('ArrowDown');
    assert.equal(h.api.handleGridKeydown(event), true);
    assert.equal(event.wasPrevented(), true);
    assert.equal(h.state.selectedRow, 1);
    assert.equal(h.state.selectedColumn, 0);
    assert.deepEqual(h.state.selectedRange, { startRow: 1, startColumn: 0, endRow: 1, endColumn: 0 });
    assert.deepEqual(h.calls.at(-1), [1, 0]);

    h.api.handleGridKeydown(key('ArrowRight'));
    assert.equal(h.state.selectedRow, 1);
    assert.equal(h.state.selectedColumn, 1);
});

test('selection never leaves the grid bounds', () => {
    const h = makeHarness();
    h.api.handleGridKeydown(key('ArrowUp'));
    h.api.handleGridKeydown(key('ArrowLeft'));
    assert.equal(h.state.selectedRow, 0);
    assert.equal(h.state.selectedColumn, 0);
});

test('Shift+Arrow extends the selection from the anchor', () => {
    const h = makeHarness();
    h.api.handleGridKeydown(key('ArrowDown'));
    h.api.handleGridKeydown(key('ArrowRight', { shiftKey: true }));
    assert.deepEqual(h.state.selectedRange, { startRow: 1, startColumn: 0, endRow: 1, endColumn: 1 });
    assert.equal(h.state.selectedColumn, 1);
    h.api.handleGridKeydown(key('ArrowDown', { shiftKey: true }));
    assert.deepEqual(h.state.selectedRange, { startRow: 1, startColumn: 0, endRow: 2, endColumn: 1 });
});

test('Tab and Enter commit-style navigation, Shift reverses it', () => {
    const h = makeHarness();
    h.api.handleGridKeydown(key('ArrowDown'));
    h.api.handleGridKeydown(key('Tab'));
    assert.equal(h.state.selectedColumn, 1);
    h.api.handleGridKeydown(key('Tab', { shiftKey: true }));
    assert.equal(h.state.selectedColumn, 0);
    h.api.handleGridKeydown(key('Enter', { shiftKey: true }));
    assert.equal(h.state.selectedRow, 0);
    h.api.handleGridKeydown(key('Enter'));
    assert.equal(h.state.selectedRow, 1);
});

test('Home/End, Ctrl+Home/End and Page keys jump to edges', () => {
    const h = makeHarness();
    h.api.handleGridKeydown(key('End'));
    assert.equal(h.state.selectedColumn, 16383);
    h.api.handleGridKeydown(key('Home'));
    assert.equal(h.state.selectedColumn, 0);
    h.api.handleGridKeydown(key('End', { ctrlKey: true }));
    assert.equal(h.state.selectedRow, 999999);
    h.api.handleGridKeydown(key('Home', { ctrlKey: true }));
    assert.equal(h.state.selectedRow, 0);
    h.api.handleGridKeydown(key('PageDown'));
    assert.equal(h.state.selectedRow, 25);
    h.api.handleGridKeydown(key('PageUp'));
    assert.equal(h.state.selectedRow, 0);
});

test('Ctrl+Arrow jumps to the edge of a contiguous data block', () => {
    const filled = [[0, 0], [0, 1], [0, 2], [0, 5]].map(([r, c]) => [r, c, { value_type: 'number', value: 1 }]);
    const h = makeHarness(filled);
    h.api.handleGridKeydown(key('ArrowRight', { ctrlKey: true }));
    assert.equal(h.state.selectedColumn, 2, 'stops at the last cell of the run');
    h.api.handleGridKeydown(key('ArrowRight', { ctrlKey: true }));
    assert.equal(h.state.selectedColumn, 5, 'jumps to the next filled cell across a gap');
});

test('Ctrl+Arrow from a blank cell jumps to the first filled cell', () => {
    const filled = [[3, 0], [7, 0]].map(([r, c]) => [r, c, { value_type: 'number', value: 1 }]);
    const h = makeHarness(filled);
    h.api.handleGridKeydown(key('ArrowDown', { ctrlKey: true }));
    assert.equal(h.state.selectedRow, 3);
});

test('Escape collapses a multi-cell selection to its anchor', () => {
    const h = makeHarness();
    h.api.handleGridKeydown(key('ArrowDown'));
    h.api.handleGridKeydown(key('ArrowRight', { shiftKey: true }));
    h.api.handleGridKeydown(key('Escape'));
    assert.deepEqual(h.state.selectedRange, { startRow: 1, startColumn: 0, endRow: 1, endColumn: 0 });
});

test('unhandled and Alt-modified keys are ignored', () => {
    const h = makeHarness();
    assert.equal(h.api.handleGridKeydown(key('a')), false);
    assert.equal(h.api.handleGridKeydown(key('ArrowDown', { altKey: true })), false);
    assert.equal(h.state.selectedRow, 0);
});

test('the surface exposes a focusable grid and a committing formula bar', () => {
    const surface = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url), 'utf8');
    const gridSource = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');
    assert.match(surface, /gridHost\.setAttribute\('role', 'grid'\)/);
    assert.match(surface, /gridHost\.setAttribute\('tabindex', '0'\)/);
    assert.match(surface, /event\.key === 'Enter' \|\| event\.key === 'Tab'/);
    assert.match(gridSource, /gridHostEl\.addEventListener\?\.\('keydown'/);
    assert.match(gridSource, /handleGridKeydown\(event\);/);
});

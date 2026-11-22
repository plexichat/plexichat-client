import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};
window.renderSpinner = () => document.createElement('div');

const { installGrid } = await import('../../src/js/suite/apps/plexisum/workspace/grid.js');

function makeHarness() {
    const engineCalls = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
        univerHandle: {
            setColumnWidths: (entries) => engineCalls.push(['col', entries]),
            setRowHeights: (entries) => engineCalls.push(['row', entries]),
        },
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {},
    };
    const root = document.createElement('div');
    const columnHeaders = document.createElement('div');
    const rowHeaders = document.createElement('div');
    rowHeaders.className = 'plexisum-row-headers';
    const gridHostEl = document.createElement('div');
    root.append(columnHeaders, rowHeaders, gridHostEl);
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, columnHeaders, gridHostEl,
        revision: element(), formulaBar: element(), sheetTabs: element(),
        statusEl: element(), gridLoading: element(), live: {},
    });
    api.renderColumnHeaderStrip();
    return { state, api, root, columnHeaders, rowHeaders, engineCalls };
}

function mouse(type, target, clientX, clientY) {
    target.dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX, clientY,
    }));
}

test('column headers expose resize grips', () => {
    const h = makeHarness();
    const headers = h.columnHeaders.querySelectorAll('.plexisum-col-header');
    assert.ok(headers.length >= 3);
    assert.ok(headers[2].querySelector('.plexisum-col-resize-grip'));
});

test('dragging a column grip changes the width and repaints the engine', () => {
    const h = makeHarness();
    const grip = h.columnHeaders.querySelectorAll('.plexisum-col-resize-grip')[2];
    mouse('mousedown', grip, 100, 10);
    document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 180, clientY: 10 }));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    assert.equal(h.state.columnWidths.get(2), 176);
    assert.deepEqual(h.engineCalls.find((c) => c[0] === 'col')[1], [{ column: 2, width: 176 }]);
});

test('column width is clamped to a sane range', () => {
    const h = makeHarness();
    const grip = h.columnHeaders.querySelectorAll('.plexisum-col-resize-grip')[0];
    mouse('mousedown', grip, 100, 10);
    document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 5000, clientY: 10 }));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    assert.equal(h.state.columnWidths.get(0), 600);
});

test('row headers are rendered with resize grips', () => {
    const h = makeHarness();
    const headers = h.rowHeaders.querySelectorAll('.plexisum-row-header');
    assert.equal(headers.length, 60);
    assert.equal(headers[0].getAttribute('role'), 'rowheader');
    assert.ok(headers[3].querySelector('.plexisum-row-resize-grip'));
});

test('dragging a row grip changes the height and repaints the engine', () => {
    const h = makeHarness();
    const grip = h.rowHeaders.querySelectorAll('.plexisum-row-resize-grip')[3];
    mouse('mousedown', grip, 10, 50);
    document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 80 }));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    assert.equal(h.state.rowHeights.get(3), 54);
    assert.deepEqual(h.engineCalls.find((c) => c[0] === 'row')[1], [{ row: 3, height: 54 }]);
});

test('resize handlers are wired in the grid and chrome', () => {
    const grid = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');
    const surface = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url), 'utf8');
    assert.match(grid, /function beginColumnResize\(/);
    assert.match(grid, /function beginRowResize\(/);
    assert.match(grid, /plexisum-col-resize-grip/);
    assert.match(surface, /plexisum-row-headers/);
});

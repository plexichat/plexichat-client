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

function makeHarness() {
    const calls = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20,
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; calls.push([r, c]); },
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
    return { state, api, calls, gridHostEl };
}

function point(row, column) {
    return { clientX: 100 + 48 + column * 96 + 10, clientY: 50 + 24 + row * 24 + 10 };
}

function mouse(type, p, extra = {}) {
    return new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0,
        clientX: p.clientX, clientY: p.clientY, ...extra,
    });
}

test('shift-click extends the selection from the existing anchor', () => {
    const h = makeHarness();
    h.api.selectRange(1, 2, 1, 2);
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(4, 5), { shiftKey: true }));
    assert.deepEqual(h.state.selectedRange, {
        startRow: 1, startColumn: 2, endRow: 4, endColumn: 5,
    });
    document.dispatchEvent(mouse('mouseup', point(4, 5)));
});

test('a drag following a shift-click keeps the original anchor', () => {
    const h = makeHarness();
    h.api.selectRange(2, 1, 2, 1);
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(3, 2), { shiftKey: true }));
    document.dispatchEvent(mouse('mousemove', point(5, 6)));
    assert.deepEqual(h.state.selectedRange, {
        startRow: 2, startColumn: 1, endRow: 5, endColumn: 6,
    });
    document.dispatchEvent(mouse('mouseup', point(5, 6)));
});

test('shift-click above and left of the anchor keeps the anchor as the start', () => {
    const h = makeHarness();
    h.api.selectRange(4, 4, 4, 4);
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(1, 1), { shiftKey: true }));
    assert.deepEqual(h.state.selectedRange, {
        startRow: 4, startColumn: 4, endRow: 1, endColumn: 1,
    });
    document.dispatchEvent(mouse('mouseup', point(1, 1)));
});

test('a plain drag after a shift-click starts a fresh selection', () => {
    const h = makeHarness();
    h.api.selectRange(1, 1, 1, 1);
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(4, 4), { shiftKey: true }));
    document.dispatchEvent(mouse('mouseup', point(4, 4)));
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(6, 6)));
    assert.deepEqual(h.state.selectedRange, {
        startRow: 6, startColumn: 6, endRow: 6, endColumn: 6,
    });
    document.dispatchEvent(mouse('mouseup', point(6, 6)));
});

test('shift-click updates the active cell to the clicked point', () => {
    const h = makeHarness();
    h.api.selectRange(0, 0, 0, 0);
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(3, 7), { shiftKey: true }));
    assert.deepEqual(h.calls.at(-1), [3, 7]);
    document.dispatchEvent(mouse('mouseup', point(3, 7)));
});

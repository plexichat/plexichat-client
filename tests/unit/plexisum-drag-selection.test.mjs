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
        setBusy() {},
        setStatus() {},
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
    return { state, api, calls, root, gridHostEl };
}

// Grid origin: host(100,50) + row header 48 + column header 24.
function point(row, column) {
    return { clientX: 100 + 48 + column * 96 + 10, clientY: 50 + 24 + row * 24 + 10 };
}

function mouse(type, p) {
    return new window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: p.clientX, clientY: p.clientY });
}

test('cellFromPoint maps pointer coordinates to grid coordinates', () => {
    const h = makeHarness();
    assert.deepEqual(h.api.cellFromPoint(point(0, 0).clientX, point(0, 0).clientY), { row: 0, column: 0 });
    assert.deepEqual(h.api.cellFromPoint(point(4, 3).clientX, point(4, 3).clientY), { row: 4, column: 3 });
});

test('a drag selects a rectangular range from anchor to cursor', () => {
    const h = makeHarness();
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(0, 0)));
    assert.deepEqual(h.state.selectedRange, { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 });
    document.dispatchEvent(mouse('mousemove', point(2, 3)));
    assert.deepEqual(h.state.selectedRange, { startRow: 0, startColumn: 0, endRow: 2, endColumn: 3 });
    document.dispatchEvent(mouse('mouseup', point(2, 3)));
    assert.deepEqual(h.state.selectedRange, { startRow: 0, startColumn: 0, endRow: 2, endColumn: 3 });
});

test('a reversed drag normalizes through the anchor', () => {
    const h = makeHarness();
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(3, 4)));
    document.dispatchEvent(mouse('mousemove', point(1, 1)));
    assert.deepEqual(h.state.selectedRange, { startRow: 3, startColumn: 4, endRow: 1, endColumn: 1 });
});

test('mousemove after mouseup no longer extends the selection', () => {
    const h = makeHarness();
    h.gridHostEl.dispatchEvent(mouse('mousedown', point(0, 0)));
    document.dispatchEvent(mouse('mouseup', point(0, 0)));
    document.dispatchEvent(mouse('mousemove', point(5, 5)));
    assert.equal(h.state.selectedRange.endRow, 0);
    assert.equal(h.state.selectedRange.endColumn, 0);
});

test('the highlight overlay reflects the selected rectangle', () => {
    const h = makeHarness();
    h.api.selectRange(1, 2, 3, 4);
    h.api.renderSelectionOverlay();
    const overlay = h.gridHostEl.querySelector('.plexisum-selection-overlay');
    assert.ok(overlay, 'selection overlay should be rendered into the grid host');
    assert.equal(overlay.classList.contains('is-visible'), true);
    assert.equal(overlay.style.left, `${48 + 2 * 96}px`);
    assert.equal(overlay.style.top, `${24 + 1 * 24}px`);
    assert.equal(overlay.style.width, `${3 * 96}px`);
    assert.equal(overlay.style.height, `${3 * 24}px`);
});

test('drag selection is installed once on the grid host', () => {
    const h = makeHarness();
    assert.equal(h.gridHostEl.dataset.dragSelectionInstalled, '1');
    h.api.installDragSelection();
    assert.equal(h.gridHostEl.dataset.dragSelectionInstalled, '1');
});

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
    for (const [r, c, value] of seed) {
        state.cells.set(r * 16384 + c, { value_type: typeof value === 'number' ? 'number' : 'text', value });
    }
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; calls.push([r, c]); },
        applyCellValues: (entries, options) => { calls.push(['fill', entries, options]); },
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
    // installGrid overwrites api.applyCellValues, so stub it afterwards.
    api.applyCellValues = (entries, options) => { calls.push(['fill', entries, options]); };
    return { state, api, calls, root, gridHostEl };
}

function point(row, column) {
    return { clientX: 100 + 48 + column * 96 + 10, clientY: 50 + 24 + row * 24 + 10 };
}

function mouse(type, target, p) {
    const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: p?.clientX ?? 0, clientY: p?.clientY ?? 0 });
    target.dispatchEvent(event);
    return event;
}

test('buildFillSeries repeats a single constant', () => {
    assert.deepEqual(buildFillSeries([7], 3), [7, 7, 7]);
});

test('buildFillSeries continues an arithmetic sequence', () => {
    assert.deepEqual(buildFillSeries([1, 2], 4), [3, 4, 5, 6]);
    assert.deepEqual(buildFillSeries([10, 7], 2), [4, 1]);
});

test('buildFillSeries increments a trailing number in text', () => {
    assert.deepEqual(buildFillSeries(['Item1', 'Item2'], 3), ['Item3', 'Item4', 'Item5']);
});

test('buildFillSeries cycles other values', () => {
    assert.deepEqual(buildFillSeries(['A', 'B'], 3), ['A', 'B', 'A']);
    assert.deepEqual(buildFillSeries([], 2), ['', '']);
});

test('the fill handle is positioned at the selection bottom-right', () => {
    const h = makeHarness();
    h.api.selectRange(1, 1, 3, 2);
    const handle = h.gridHostEl.querySelector('.plexisum-fill-handle');
    assert.ok(handle, 'fill handle should exist');
    assert.equal(handle.style.display, 'block');
    assert.equal(handle.style.left, `${48 + 3 * 96 - 5}px`);
    assert.equal(handle.style.top, `${24 + 4 * 24 - 5}px`);
});

test('dragging the handle fills a numeric series', () => {
    const h = makeHarness([[0, 0, 1], [1, 0, 2]]);
    h.api.selectRange(0, 0, 1, 0);
    const handle = h.gridHostEl.querySelector('.plexisum-fill-handle');
    mouse('mousedown', handle, point(0, 0));
    document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: point(4, 0).clientX, clientY: point(4, 0).clientY }));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    const fillCall = h.calls.find((entry) => entry[0] === 'fill');
    assert.ok(fillCall, 'applyCellValues should be called once');
    assert.equal(fillCall[1].length, 3);
    assert.deepEqual(fillCall[1].map((cell) => cell.value), [3, 4, 5]);
    assert.deepEqual(fillCall[1].map((cell) => cell.row), [2, 3, 4]);
    assert.deepEqual(fillCall[2], { literal: true });
});

test('dragging right fills across columns', () => {
    const h = makeHarness([[0, 0, 5], [0, 1, 10]]);
    h.api.selectRange(0, 0, 0, 1);
    const handle = h.gridHostEl.querySelector('.plexisum-fill-handle');
    mouse('mousedown', handle, point(0, 1));
    document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: point(0, 4).clientX, clientY: point(0, 4).clientY }));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    const fillCall = h.calls.find((entry) => entry[0] === 'fill');
    assert.deepEqual(fillCall[1].map((cell) => cell.value), [15, 20, 25]);
    assert.deepEqual(fillCall[1].map((cell) => cell.column), [2, 3, 4]);
});

test('fill does nothing when the handle is not dragged anywhere', () => {
    const h = makeHarness([[0, 0, 1]]);
    h.api.selectRange(0, 0, 0, 0);
    const handle = h.gridHostEl.querySelector('.plexisum-fill-handle');
    mouse('mousedown', handle, point(0, 0));
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    assert.equal(h.calls.some((entry) => entry[0] === 'fill'), false);
});

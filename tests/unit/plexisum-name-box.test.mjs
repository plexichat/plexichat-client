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
const { createWorkspaceSurface } = await import('../../src/js/suite/apps/plexisum/workspace/surface.js');

function makeHarness() {
    const calls = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20,
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
        formulaRuntime: { engine: { namedRanges: {} } },
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; calls.push([r, c]); },
        setBusy() {},
        setStatus() {},
    };
    const root = document.createElement('div');
    const nameBox = document.createElement('input');
    nameBox.className = 'plexisum-name-box';
    const address = document.createElement('span');
    address.className = 'plexisum-address';
    address.textContent = 'A1';
    root.append(nameBox, address);
    const element = () => document.createElement('div');
    installGrid({
        state, api, root,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), gridHostEl: element(), statusEl: element(),
        gridLoading: element(), live: {},
    });
    return { state, api, calls, root, nameBox, address };
}

test('parseAddressRange understands single cells and ranges', () => {
    const h = makeHarness();
    assert.deepEqual(h.api.parseAddressRange('B7'), {
        startRow: 6, startColumn: 1, endRow: 6, endColumn: 1, single: true,
    });
    assert.deepEqual(h.api.parseAddressRange('c3:a1'), {
        startRow: 0, startColumn: 0, endRow: 2, endColumn: 2, single: false,
    });
    assert.equal(h.api.parseAddressRange('A1:B2:C3'), null);
    assert.equal(h.api.parseAddressRange('not-an-address'), null);
});

test('jumpToAddress selects a single cell and updates the name box', () => {
    const h = makeHarness();
    assert.equal(h.api.jumpToAddress('D10'), true);
    assert.equal(h.state.selectedRow, 9);
    assert.equal(h.state.selectedColumn, 3);
    assert.deepEqual(h.state.selectedRange, { startRow: 9, startColumn: 3, endRow: 9, endColumn: 3 });
    assert.equal(h.nameBox.value, 'D10');
    assert.deepEqual(h.calls.at(-1), [9, 3]);
});

test('jumpToAddress selects a range', () => {
    const h = makeHarness();
    assert.equal(h.api.jumpToAddress('B2:D5'), true);
    assert.deepEqual(h.state.selectedRange, { startRow: 1, startColumn: 1, endRow: 4, endColumn: 3 });
    assert.equal(h.nameBox.value, 'B2:D5');
});

test('jumpToAddress resolves a named range from the formula engine', () => {
    const h = makeHarness();
    h.state.formulaRuntime.engine.namedRanges.TOTAL = 'C4:C9';
    assert.equal(h.api.jumpToAddress('total'), true);
    assert.deepEqual(h.state.selectedRange, { startRow: 3, startColumn: 2, endRow: 8, endColumn: 2 });
});

test('invalid input is rejected without moving the selection', () => {
    const h = makeHarness();
    assert.equal(h.api.jumpToAddress('ZZZ9999999'), false);
    assert.equal(h.state.selectedRow, 0);
    assert.equal(h.state.selectedColumn, 0);
    assert.equal(h.api.jumpToAddress(''), false);
});

test('the surface renders a keyboard-wired Name box', () => {
    const container = document.createElement('div');
    const state = { title: 'Test', pinned: false, isTemplate: false, canEdit: true, cells: new Map(), selectedRow: 0, selectedColumn: 0 };
    const api = {};
    const surface = createWorkspaceSurface(container, { onBack() {}, state, api });
    const nameBox = surface.root.querySelector('.plexisum-name-box');
    assert.ok(nameBox, 'name box input must exist');
    assert.equal(nameBox.tagName, 'INPUT');
    assert.match(nameBox.getAttribute('aria-label'), /Name box/);
    let jumped = null;
    api.jumpToAddress = (value) => { jumped = value; };
    nameBox.value = 'E4';
    nameBox.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    assert.equal(jumped, 'E4');
});

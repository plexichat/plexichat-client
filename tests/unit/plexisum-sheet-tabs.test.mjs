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
    localStorage.clear();
    const renames = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        workbookId: 'w1',
        sheets: [{ id: 's1', name: 'Alpha' }, { id: 's2', name: 'Beta' }, { id: 's3', name: 'Gamma' }],
        activeSheetId: 's1',
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {}, loadViewport: async () => {}, openSheetMenu() {},
        renameSheet: async (workbookId, sheetId, name) => { renames.push([workbookId, sheetId, name]); return { name }; },
    };
    const root = document.createElement('div');
    const sheetTabs = document.createElement('div');
    root.appendChild(sheetTabs);
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, sheetTabs,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        gridHostEl: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    api.renderSheetTabs();
    return { state, api, root, sheetTabs, renames };
}

function tabs(h) {
    return Array.from(h.sheetTabs.querySelectorAll('.plexisum-sheet-tab'));
}

function drag(type, target) {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    event.dataTransfer = { setData() {}, getData() { return ''; } };
    target.dispatchEvent(event);
    return event;
}

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('tabs render with colour dots and correct selection state', () => {
    const h = makeHarness();
    const list = tabs(h);
    assert.equal(list.length, 3);
    assert.equal(list[0].getAttribute('aria-selected'), 'true');
    assert.equal(list[1].getAttribute('aria-selected'), 'false');
    for (const tab of list) assert.ok(tab.querySelector('.plexisum-sheet-color'));
});

test('clicking the dot cycles and persists a sheet colour', () => {
    const h = makeHarness();
    const dot = tabs(h)[0].querySelector('.plexisum-sheet-color');
    dot.click();
    assert.equal(h.state.sheetColors.get('s1'), 0);
    const stored = JSON.parse(localStorage.getItem('plexisum.sheetPrefs.w1'));
    assert.equal(stored.colors.s1, 0);
    tabs(h)[0].querySelector('.plexisum-sheet-color').click();
    assert.equal(h.state.sheetColors.get('s1'), 1);
});

test('double-click renames a sheet inline and persists through the API', async () => {
    const h = makeHarness();
    const label = tabs(h)[0].querySelector('.plexisum-sheet-label');
    label.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    const editor = h.sheetTabs.querySelector('.plexisum-sheet-rename');
    assert.ok(editor, 'inline editor should replace the label');
    editor.value = 'Renamed';
    editor.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(h.state.sheets[0].name, 'Renamed');
    assert.deepEqual(h.renames[0], ['w1', 's1', 'Renamed']);
});

test('dragging a tab reorders sheets and persists the order', () => {
    const h = makeHarness();
    const list = tabs(h);
    drag('dragstart', list[0]);
    drag('dragover', list[2]);
    drag('drop', list[2]);
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s2', 's3', 's1']);
    assert.equal(h.state.activeSheetId, 's1');
    assert.deepEqual(JSON.parse(localStorage.getItem('plexisum.sheetPrefs.w1')).order, ['s2', 's3', 's1']);
});

test('persisted preferences are applied on the next install', () => {
    localStorage.setItem('plexisum.sheetPrefs.w1', JSON.stringify({ order: ['s3', 's1', 's2'], colors: { s2: 2 } }));
    // Build a second harness without clearing storage.
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        workbookId: 'w1',
        sheets: [{ id: 's1', name: 'Alpha' }, { id: 's2', name: 'Beta' }, { id: 's3', name: 'Gamma' }],
        activeSheetId: 's1', selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, busy: false, canEdit: true,
    };
    const api = { cellKey: (r, c) => r * 16384 + c, selectCell() {}, setBusy() {}, setStatus() {}, loadViewport: async () => {}, openSheetMenu() {} };
    const root = document.createElement('div');
    const sheetTabs = document.createElement('div');
    const element = () => document.createElement('div');
    installGrid({ state, api, root, sheetTabs, revision: element(), formulaBar: element(), columnHeaders: element(), gridHostEl: element(), statusEl: element(), gridLoading: element(), live: {} });
    api.renderSheetTabs();
    const h = { state, sheetTabs };
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s3', 's1', 's2']);
    assert.equal(h.state.sheetColors.get('s2'), 2);
});

test('sheet tab features are wired in source', () => {
    const grid = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');
    assert.match(grid, /function reorderSheet\(/);
    assert.match(grid, /function beginSheetRename\(/);
    assert.match(grid, /function cycleSheetColor\(/);
    assert.match(grid, /tab\.addEventListener\('dragstart'/);
    assert.match(grid, /keyEvent\.altKey && \(/);
});

test('Alt+ArrowUp/Down reorders sheet tabs and persists the order', () => {
    const h = makeHarness();
    key(tabs(h)[0], { key: 'ArrowDown', altKey: true });
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s2', 's1', 's3']);
    assert.equal(h.state.activeSheetId, 's1');
    assert.deepEqual(JSON.parse(localStorage.getItem('plexisum.sheetPrefs.w1')).order, ['s2', 's1', 's3']);
    // A second press works on the freshly re-rendered tab (same id, new node).
    const moved = tabs(h).find((tab) => tab.dataset.sheetId === 's1');
    assert.ok(moved, 'moved tab is re-rendered with its sheet id');
    key(moved, { key: 'ArrowUp', altKey: true });
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s1', 's2', 's3']);
});

test('Alt+ArrowLeft/Right reorders sheet tabs too', () => {
    const h = makeHarness();
    key(tabs(h)[0], { key: 'ArrowRight', altKey: true });
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s2', 's1', 's3']);
    key(tabs(h)[2], { key: 'ArrowLeft', altKey: true });
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s2', 's3', 's1']);
});

test('plain arrows, other modifiers and boundary Alt+Arrows never reorder', () => {
    const h = makeHarness();
    const tab = tabs(h)[0];
    key(tab, { key: 'ArrowDown' });
    key(tab, { key: 'ArrowDown', ctrlKey: true });
    key(tab, { key: 'ArrowDown', shiftKey: true });
    key(tab, { key: 'ArrowUp', altKey: true });
    key(tabs(h)[2], { key: 'ArrowDown', altKey: true });
    assert.deepEqual(h.state.sheets.map((sheet) => sheet.id), ['s1', 's2', 's3']);
});

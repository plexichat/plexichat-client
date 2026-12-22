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
    localStorage.clear();
    const menus = [];
    const state = {
        cells: new Map([[0, { value_type: 'number', value: 7 }]]),
        rowCount: 60, columnCount: 20, filters: [],
        workbookId: 'w1',
        sheets: [
            { id: 's1', name: 'Alpha' },
            { id: 's2', name: 'Beta' },
            { id: 's3', name: 'Gamma' },
        ],
        activeSheetId: 's1',
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {}, loadViewport: async () => {}, openSheetMenu() {},
        openContextMenu: (event, items) => menus.push(items),
    };
    const root = document.createElement('div');
    const sheetTabs = document.createElement('div');
    root.appendChild(sheetTabs);
    const gridHostEl = document.createElement('div');
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, sheetTabs, gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        statusEl: element(), gridLoading: element(), live: {},
    });
    // installGrid overwrites api.loadViewport with its networked version.
    api.loadViewport = async () => {};
    api.renderSheetTabs();
    return { state, api, root, sheetTabs, gridHostEl, menus };
}

function tabs(h) {
    return Array.from(h.sheetTabs.querySelectorAll('.plexisum-sheet-tab'));
}

function keyEvent(key, extra = {}) {
    return new window.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true, ...extra,
    });
}

test('duplicating a sheet inserts a copy with a unique name and snapshots its cells', () => {
    const h = makeHarness();
    const copy = h.api.duplicateSheet(h.state.sheets[0]);
    assert.equal(copy.id, 's1-copy');
    assert.equal(copy.name, 'Alpha (copy)');
    assert.deepEqual(h.state.sheets.map((s) => s.id), ['s1', 's1-copy', 's2', 's3']);
    assert.equal(h.state.activeSheetId, 's1-copy');
    assert.deepEqual(h.state.cells.get(0), { value_type: 'number', value: 7 });
    assert.equal(h.state.sheetCells.get('s1').get(0).value, 7);
    assert.deepEqual(JSON.parse(localStorage.getItem('plexisum.sheetPrefs.w1')).order, [
        's1', 's1-copy', 's2', 's3',
    ]);
});

test('repeated duplication disambiguates copy names', () => {
    const h = makeHarness();
    h.api.duplicateSheet(h.state.sheets[0]);
    const second = h.api.duplicateSheet(h.state.sheets[0]);
    assert.equal(second.name, 'Alpha (copy 2)');
});

test('hiding a sheet marks its tab hidden and persists the flag', () => {
    const h = makeHarness();
    h.api.hideSheet(h.state.sheets[1]);
    assert.equal(h.state.sheets[1].hidden, true);
    assert.ok(tabs(h)[1].classList.contains('is-hidden'));
    const stored = JSON.parse(localStorage.getItem('plexisum.sheetPrefs.w1'));
    assert.deepEqual(stored.hidden, ['s2']);
});

test('hiding the active sheet switches to the first visible sheet', () => {
    const h = makeHarness();
    h.api.hideSheet(h.state.sheets[0]);
    assert.equal(h.state.activeSheetId, 's2');
});

test('toggling visibility restores a hidden sheet', () => {
    const h = makeHarness();
    h.api.hideSheet(h.state.sheets[2]);
    h.api.toggleSheetHidden(h.state.sheets[2]);
    assert.equal(h.state.sheets[2].hidden, false);
    assert.equal(tabs(h)[2].classList.contains('is-hidden'), false);
    assert.deepEqual(JSON.parse(localStorage.getItem('plexisum.sheetPrefs.w1')).hidden, []);
});

test('clicking a hidden tab unhides and activates it', () => {
    const h = makeHarness();
    h.api.hideSheet(h.state.sheets[1]);
    tabs(h)[1].click();
    assert.equal(h.state.sheets[1].hidden, false);
    assert.equal(h.state.activeSheetId, 's2');
});

test('hidden flags are restored from persisted preferences', () => {
    localStorage.setItem('plexisum.sheetPrefs.w1', JSON.stringify({ hidden: ['s3'] }));
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [], workbookId: 'w1',
        sheets: [{ id: 's1', name: 'Alpha' }, { id: 's2', name: 'Beta' }, { id: 's3', name: 'Gamma' }],
        activeSheetId: 's1', selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, busy: false, canEdit: true,
    };
    const api = { cellKey: (r, c) => r * 16384 + c, selectCell() {}, setBusy() {}, setStatus() {}, loadViewport: async () => {} };
    const sheetTabs = document.createElement('div');
    const element = () => document.createElement('div');
    installGrid({ state, api, root: element(), sheetTabs, gridHostEl: element(), revision: element(), formulaBar: element(), columnHeaders: element(), statusEl: element(), gridLoading: element(), live: {} });
    api.renderSheetTabs();
    assert.equal(state.sheets[2].hidden, true);
    assert.ok(Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab'))[2].classList.contains('is-hidden'));
});

test('keyboard shortcuts on a focused sheet tab duplicate and hide it (Ctrl+Shift+H to hide)', () => {
    const h = makeHarness();
    tabs(h)[1].dispatchEvent(keyEvent('d', { ctrlKey: true }));
    assert.deepEqual(h.state.sheets.map((s) => s.id), ['s1', 's2', 's2-copy', 's3']);
    tabs(h)[2].dispatchEvent(keyEvent('h', { ctrlKey: true, shiftKey: true }));
    assert.equal(h.state.sheets[2].hidden, true);
});

test('Delete on a focused sheet tab hides it', () => {
    const h = makeHarness();
    tabs(h)[2].dispatchEvent(keyEvent('Delete'));
    assert.equal(h.state.sheets[2].hidden, true);
});

test('Ctrl+Shift+D / Ctrl+Shift+H act on the active sheet from the grid', () => {
    const h = makeHarness();
    const event = (key) => ({ key, ctrlKey: true, shiftKey: true, preventDefault() {} });
    assert.equal(h.api.handleGridKeydown(event('D')), true);
    assert.equal(h.state.sheets.length, 4);
    assert.equal(h.state.activeSheetId, 's1-copy');
    assert.equal(h.api.handleGridKeydown(event('H')), true);
    assert.equal(h.state.sheets.find((s) => s.id === 's1-copy').hidden, true);
});

test('the sheet actions affordance exposes duplicate and hide menu items', () => {
    const h = makeHarness();
    tabs(h)[0].querySelector('.plexisum-sheet-actions').click();
    assert.equal(h.menus.length, 1);
    assert.deepEqual(h.menus[0].map((item) => item.label), ['Duplicate sheet', 'Hide sheet']);
    h.menus[0][1].action();
    assert.equal(h.state.sheets[0].hidden, true);
});

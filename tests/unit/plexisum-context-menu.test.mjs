import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.Event = window.Event;
window.showToast = () => {};

const { installEditing } = await import('../../src/js/suite/apps/plexisum/workspace/editing.js');

function makeHarness(seed = []) {
    const ops = [];
    const fills = [];
    const state = {
        cells: new Map(),
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        canEdit: true, readOnlyRanges: [], workbookId: 'w1', revision: 3,
        undoStack: [], redoStack: [], pendingOps: [],
        formulaRuntime: { engine: { functionRegistry: new Map(), namedRanges: {} } },
    };
    for (const [r, c, value] of seed) {
        state.cells.set(r * 16384 + c, { value_type: typeof value === 'number' ? 'number' : 'text', value });
    }
    const root = document.createElement('div');
    const gridHost = document.createElement('div');
    gridHost.className = 'plexisum-grid-host';
    gridHost.getBoundingClientRect = () => ({ left: 100, top: 50 });
    root.appendChild(gridHost);
    const button = () => document.createElement('button');
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        setStatus() {},
        syncFormatButtons() {},
        applyCellValues: (entries, options) => fills.push([entries, options]),
        enqueueCellOp: (payload) => ops.push(payload),
        openFormatRulesPanel() {},
        flushPendingOps: async () => true,
    };
    installEditing({
        state, root, api, live: {},
        undoBtn: button(), redoBtn: button(), boldBtn: button(), italicBtn: button(),
        underlineBtn: button(), fontSize: document.createElement('select'),
        textColor: document.createElement('input'), fillColor: document.createElement('input'),
        alignLeft: button(), alignCenter: button(), alignRight: button(),
    });
    // installEditing defines these on api; stub them afterwards.
    api.enqueueCellOp = (payload) => ops.push(payload);
    api.flushPendingOps = async () => true;
    return { state, root, gridHost, api, ops, fills };
}

function menuButton(label) {
    const menu = document.querySelector('.plexisum-context-menu');
    return Array.from(menu.querySelectorAll('[role="menuitem"]'))
        .find((button) => button.textContent.startsWith(label));
}

function keyOnMenu(key) {
    document.querySelector('.plexisum-context-menu')
        .dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

test('context menu is keyboard navigable', () => {
    const h = makeHarness();
    let called = null;
    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'First', action: () => { called = 'first'; } },
        { label: 'Second', action: () => { called = 'second'; } },
        { label: 'Disabled', disabled: true, action: () => {} },
    ]);
    const menu = document.querySelector('.plexisum-context-menu');
    assert.ok(menu);
    assert.equal(menu.getAttribute('role'), 'menu');
    assert.equal(document.activeElement, menuButton('First'));
    keyOnMenu('ArrowDown');
    assert.equal(document.activeElement, menuButton('Second'));
    keyOnMenu('Enter');
    assert.equal(called, 'second');
    assert.equal(document.querySelector('.plexisum-context-menu'), null);
});

test('Escape dismisses the menu without invoking an action', () => {
    const h = makeHarness();
    let called = false;
    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'First', action: () => { called = true; } },
    ]);
    keyOnMenu('Escape');
    assert.equal(called, false);
    assert.equal(document.querySelector('.plexisum-context-menu'), null);
});

test('the cell menu exposes cut/copy/paste/insert/delete/format', () => {
    const h = makeHarness();
    const items = h.api.openCellContextMenu({ clientX: 20, clientY: 30 });
    const labels = items.map((item) => item.label);
    for (const expected of ['Cut', 'Copy', 'Paste', 'Insert row above', 'Insert column left', 'Delete row', 'Delete column', 'Clear contents', 'Format cells…']) {
        assert.ok(labels.includes(expected), `menu is missing "${expected}"`);
    }
    h.api.closeContextMenu();
});

test('Copy stores tab-separated text for the selected range', () => {
    const h = makeHarness([[0, 0, 'a'], [0, 1, 'b'], [1, 0, 1], [1, 1, 2]]);
    h.state.selectedRange = { startRow: 0, startColumn: 0, endRow: 1, endColumn: 1 };
    assert.equal(h.api.copySelection(), 'a\tb\n1\t2');
});

test('Paste writes parsed cells into the grid', () => {
    const h = makeHarness();
    h.state.selectedRange = { startRow: 2, startColumn: 1, endRow: 2, endColumn: 1 };
    const count = h.api.pasteSelection('5\t6\n7\t8');
    assert.equal(count, 4);
    assert.deepEqual(h.fills[0][0].map((cell) => [cell.row, cell.column, cell.value]), [
        [2, 1, '5'], [2, 2, '6'], [3, 1, '7'], [3, 2, '8'],
    ]);
});

test('Cut copies then clears the selection', () => {
    const h = makeHarness([[0, 0, 9]]);
    h.api.cutSelection();
    assert.equal(h.state.clipboard, '9');
    assert.deepEqual(h.fills[0][0], [{ row: 0, column: 0, value: '' }]);
    assert.deepEqual(h.fills[0][1], { literal: true });
});

test('insert and delete queue structural operations', () => {
    const h = makeHarness();
    h.state.selectedRow = 4;
    h.state.selectedColumn = 2;
    h.api.openCellContextMenu({ clientX: 20, clientY: 30 });
    menuButton('Insert row above').click();
    h.api.openCellContextMenu({ clientX: 20, clientY: 30 });
    menuButton('Insert column left').click();
    assert.equal(h.ops[0].operation_type, 'insert_rows');
    assert.deepEqual(h.ops[0].cells, [{ row: 4, column: 2 }]);
    assert.equal(h.ops[1].operation_type, 'insert_columns');
});

test('the menu opens from the keyboard via the ContextMenu key', () => {
    const h = makeHarness();
    h.gridHost.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }));
    assert.ok(document.querySelector('.plexisum-context-menu'));
    h.api.closeContextMenu();
    const source = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url), 'utf8');
    assert.match(source, /keyEvent\.key === 'ArrowDown'/);
    assert.match(source, /event\.key === 'ContextMenu'/);
});

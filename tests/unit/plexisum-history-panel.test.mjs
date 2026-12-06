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

function makeHarness() {
    const undone = [];
    const redone = [];
    const live = {};
    const state = {
        cells: new Map(), selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        canEdit: true, readOnlyRanges: [], revision: 1,
        undoStack: [
            { operation_type: 'set_cell', forward: [{ row: 0 }], inverse: [{ row: 0 }] },
            { operation_type: 'set_format', forward: [{ row: 1 }, { row: 2 }], inverse: [] },
            { operation_type: 'insert_rows', forward: [], inverse: [] },
        ],
        redoStack: [
            { operation_type: 'set_cell', forward: [{ row: 5 }], inverse: [] },
            { operation_type: 'set_format', forward: [{ row: 6 }], inverse: [] },
        ],
        formulaRuntime: { engine: { functionRegistry: new Map(), namedRanges: {} } },
    };
    const root = document.createElement('div');
    const button = () => document.createElement('button');
    const api = { cellKey: (r, c) => r * 16384 + c, setStatus() {}, syncFormatButtons() {} };
    installEditing({
        state, root, api, live,
        undoBtn: button(), redoBtn: button(), boldBtn: button(), italicBtn: button(),
        underlineBtn: button(), fontSize: document.createElement('select'),
        textColor: document.createElement('input'), fillColor: document.createElement('input'),
        alignLeft: button(), alignCenter: button(), alignRight: button(),
    });
    api.undoLastEdit = async () => { undone.push(true); state.undoStack.pop(); };
    api.redoLastEdit = async () => { redone.push(true); state.redoStack.pop(); };
    return { state, root, api, live, undone, redone };
}

test('history labels describe the operation and cell count', () => {
    const h = makeHarness();
    assert.equal(h.api.historyLabel(h.state.undoStack[0]), 'Edit cell · 1 cell');
    assert.equal(h.api.historyLabel(h.state.undoStack[1]), 'Format cells · 2 cells');
    assert.equal(h.api.historyLabel(h.state.undoStack[2]), 'Insert rows');
});

test('the panel lists both stacks with a close control', () => {
    const h = makeHarness();
    const panel = h.api.openHistoryPanel();
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.querySelectorAll('.plexisum-history-item').length, 5);
    assert.ok(panel.querySelector('.plexisum-panel-close'));
    assert.match(panel.textContent, /Undo \(3\)/);
    assert.match(panel.textContent, /Redo \(2\)/);
});

test('restoring an undo entry replays the right number of steps', async () => {
    const h = makeHarness();
    h.api.openHistoryPanel();
    assert.equal(await h.api.jumpToHistoryEntry('undo', 0), true);
    assert.equal(h.undone.length, 2);
    assert.equal(h.live.historyPanel, null);
});

test('restoring a redo entry replays redo steps', async () => {
    const h = makeHarness();
    h.api.openHistoryPanel();
    assert.equal(await h.api.jumpToHistoryEntry('redo', 0), true);
    assert.equal(h.redone.length, 1);
});

test('the close control dismisses the panel', () => {
    const h = makeHarness();
    const panel = h.api.openHistoryPanel();
    panel.querySelector('.plexisum-panel-close').click();
    assert.equal(h.root.querySelector('.plexisum-history-panel'), null);
});

test('a History button is wired into the ribbon', () => {
    const surface = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url), 'utf8');
    assert.match(surface, /historyBtn\.addEventListener\('click', \(\) => void api\.openHistoryPanel\(\)\)/);
    assert.match(surface, /undoBtn, redoBtn, historyBtn/);
    const editing = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url), 'utf8');
    assert.match(editing, /function openHistoryPanel\(/);
});

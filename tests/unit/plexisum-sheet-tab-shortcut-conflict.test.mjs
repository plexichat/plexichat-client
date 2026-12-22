/**
 * Duplicate-chord regression on the PlexiSum sheet strip.
 *
 * The sheet-tab keydown handler claimed Ctrl/Cmd+H to toggle a sheet's hidden
 * state, and the tab tooltip advertised that chord. But the workspace's global
 * shortcut registry (local-viewer/shortcuts.js) binds Ctrl+H to search and
 * replace and dispatches it in the capture phase with stopPropagation(), so
 * the tab handler could never run in the shipped app: the tooltip promised an
 * action the key never performed. The tab's own actions menu already
 * advertises Ctrl+Shift+H (the same chord the grid surface uses), so the tab
 * handler and tooltip are the stale copies.
 *
 * Scalar assertions only -- no happy-dom DOM deep-diff.
 */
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
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        workbookId: 'w1',
        sheets: [{ id: 's1', name: 'Alpha' }, { id: 's2', name: 'Beta' }],
        activeSheetId: 's1',
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell() {}, setBusy() {}, setStatus() {}, loadViewport: async () => {},
        openSheetMenu() {}, openContextMenu() {},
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
    return { state, sheetTabs };
}

function tabs(harness) {
    return Array.from(harness.sheetTabs.querySelectorAll('.plexisum-sheet-tab'));
}

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('Ctrl+Shift+H (the chord the sheet actions menu advertises) toggles hidden', () => {
    const harness = makeHarness();
    const tab = tabs(harness)[0];
    key(tab, { key: 'H', ctrlKey: true, shiftKey: true });

    assert.equal(Boolean(harness.state.sheets[0].hidden), true,
        'the tab responds to the Ctrl+Shift+H chord its menu documents');
    const hiddenTab = tabs(harness).find((node) => node.dataset.sheetId === 's1');
    assert.match(hiddenTab.title, /Ctrl\+Shift\+H/,
        'the tooltip advertises the same chord as the menu');
    assert.doesNotMatch(hiddenTab.title, /· Ctrl\+H /,
        'the tooltip no longer promises the global Ctrl+H chord');
});

test('Ctrl+H stays the global search chord and never toggles a sheet', () => {
    const harness = makeHarness();
    key(tabs(harness)[0], { key: 'h', ctrlKey: true });

    assert.equal(Boolean(harness.state.sheets[0].hidden), false,
        'Ctrl+H must stay reserved for the global search-and-replace binding');
});

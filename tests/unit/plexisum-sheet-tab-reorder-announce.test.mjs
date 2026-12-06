// PlexiSum sheet tabs are drag-reorderable and accept Alt+Arrow, but the move
// was reported only through the generic status strip ("Sheet order updated"),
// which never says which sheet moved or where it landed. These tests pin the
// dedicated polite live region added for sheet reorders. All assertions
// project to scalar/boolean values - no deep-diff of happy-dom DOM objects.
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
        selectCell() {}, setBusy() {}, setStatus() {}, loadViewport: async () => {}, openSheetMenu() {},
    };
    const root = document.createElement('div');
    const sheetTabs = document.createElement('div');
    root.appendChild(sheetTabs);
    document.body.appendChild(root);
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, sheetTabs,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        gridHostEl: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    api.renderSheetTabs();
    return { state, api, sheetTabs };
}

function tabs(h) {
    return Array.from(h.sheetTabs.querySelectorAll('.plexisum-sheet-tab'));
}
function key(node, init) {
    node.focus();
    return node.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}
function orderOf(h) {
    return h.state.sheets.map((s) => s.id).join(',');
}
function announcer(h) {
    return h.sheetTabs.querySelector('.plexisum-sheet-tab-announcer');
}

test('a single polite reorder announcer is installed and survives re-renders', () => {
    const h = makeHarness();
    const live = announcer(h);
    assert.ok(live, 'a dedicated sheet-tab reorder announcer is installed');
    assert.equal(live.getAttribute('role'), 'status');
    assert.equal(live.getAttribute('aria-live'), 'polite');
    assert.equal(live.getAttribute('aria-atomic'), 'true');
    assert.equal(live.textContent, '', 'nothing is announced before a move');
    assert.equal(h.sheetTabs.querySelectorAll('[aria-live]').length, 1, 'exactly one live region');
    assert.equal(tabs(h)[0].getAttribute('aria-keyshortcuts'),
        'Alt+ArrowUp Alt+ArrowLeft Alt+ArrowDown Alt+ArrowRight',
        'the Alt+Arrow shortcut is advertised to assistive tech');
});

test('Alt+Arrow announces the destination and keeps focus on the moved tab', () => {
    const h = makeHarness();
    const live = announcer(h);
    key(tabs(h)[0], { key: 'ArrowDown', altKey: true });
    assert.equal(orderOf(h), 's2,s1,s3');
    assert.equal(live.textContent, 'Moved Alpha after Beta', 'the new position is spoken');
    assert.equal(document.activeElement?.dataset?.sheetId, 's1', 'focus follows the moved tab');
    assert.equal(h.sheetTabs.querySelectorAll('[aria-live]').length, 1, 're-render keeps one live region');

    const moved = tabs(h).find((tab) => tab.dataset.sheetId === 's1');
    key(moved, { key: 'ArrowUp', altKey: true });
    assert.equal(orderOf(h), 's1,s2,s3');
    assert.equal(live.textContent, 'Moved Alpha before Beta', 'moving back up is spoken too');
    assert.equal(document.activeElement?.dataset?.sheetId, 's1', 'focus still follows the moved tab');
});

test('the drag path uses the same announcer', () => {
    const h = makeHarness();
    const live = announcer(h);
    const list = tabs(h);
    const dragEvent = (type, target) => {
        const e = new window.Event(type, { bubbles: true, cancelable: true });
        e.dataTransfer = { setData() {}, getData() { return ''; } };
        target.dispatchEvent(e);
    };
    dragEvent('dragstart', list[0]);
    dragEvent('dragover', list[2]);
    dragEvent('drop', list[2]);
    assert.equal(orderOf(h), 's2,s3,s1');
    assert.equal(live.textContent, 'Moved Alpha after Gamma', 'drop reorders are announced too');
});

test('one announcement per move and identical consecutive text is suppressed in source', () => {
    const h = makeHarness();
    const live = announcer(h);
    const written = [];
    let current = '';
    Object.defineProperty(live, 'textContent', {
        configurable: true,
        get() { return current; },
        set(value) { current = String(value); written.push(current); },
    });
    key(tabs(h)[0], { key: 'ArrowDown', altKey: true });
    assert.equal(written.length, 1, 'one announcement for the move');
    assert.equal(written[0], 'Moved Alpha after Beta');
    key(tabs(h).find((tab) => tab.dataset.sheetId === 's1'), { key: 'ArrowUp', altKey: true });
    assert.equal(written.length, 2, 'one announcement per subsequent move');
    assert.equal(written[1], 'Moved Alpha before Beta');
    assert.equal(h.sheetTabs.querySelectorAll('[aria-live]').length, 1, 'no second live region');
    const source = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');
    assert.match(source, /function announceSheetReorder\(message\)/);
    assert.match(source, /message === lastSheetReorderAnnouncement/, 'identical consecutive text is suppressed');
});

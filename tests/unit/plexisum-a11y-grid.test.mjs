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
const { computeVisibleWindow, MAX_ROWS } = await import('../../src/js/suite/apps/plexisum/workspace/helpers.js');

function makeHarness(scrollTop = 24000) {
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        selectedRow: 1000, selectedColumn: 3,
        selectedRange: { startRow: 1000, startColumn: 3, endRow: 1000, endColumn: 3 },
        serverRowCount: 50, revision: 0, busy: false, canEdit: true,
        columnWidths: new Map(), rowHeights: new Map(), sheetColors: new Map(),
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {},
    };
    const root = document.createElement('div');
    const gridHostEl = document.createElement('div');
    // surface.js sets these on the production host; mirror them in the harness.
    gridHostEl.setAttribute('role', 'grid');
    gridHostEl.setAttribute('aria-busy', 'true');
    Object.defineProperty(gridHostEl, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(gridHostEl, 'scrollTop', { value: scrollTop, writable: true, configurable: true });
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    return { state, api, root, gridHostEl };
}

test('MAX_ROWS addresses a million rows', () => {
    assert.equal(MAX_ROWS, 1_000_000);
});

test('computeVisibleWindow returns a bounded slice with overscan', () => {
    const view = computeVisibleWindow({ scrollTop: 24000, viewportHeight: 600, rowHeight: 24, totalRows: 1000000, overscan: 8 });
    assert.equal(view.startRow, 992);
    assert.equal(view.endRow, 1033);
    assert.equal(view.count, 42);
    assert.equal(view.offsetY, 992 * 24);
});

test('computeVisibleWindow clamps at the top and bottom of the sheet', () => {
    const top = computeVisibleWindow({ scrollTop: 0, viewportHeight: 600, rowHeight: 24, totalRows: 1000000, overscan: 8 });
    assert.equal(top.startRow, 0);
    const bottom = computeVisibleWindow({ scrollTop: 24 * 999999, viewportHeight: 600, rowHeight: 24, totalRows: 1000000, overscan: 8 });
    assert.equal(bottom.endRow, 999999);
    assert.ok(bottom.count < 100);
});

test('the virtual grid renders only the visible slice with grid semantics', () => {
    const h = makeHarness();
    const host = h.gridHostEl.querySelector('.plexisum-a11y-rows');
    assert.ok(host, 'a11y row group should exist');
    assert.equal(host.getAttribute('role'), 'rowgroup');
    assert.equal(h.gridHostEl.getAttribute('role'), 'grid');
    assert.equal(h.gridHostEl.getAttribute('aria-rowcount'), '1000000');
    assert.equal(h.gridHostEl.getAttribute('aria-colcount'), '16384');
    const rows = host.querySelectorAll('[role="row"]');
    assert.ok(rows.length > 0 && rows.length < 60, `expected a small window, got ${rows.length}`);
    assert.equal(rows[0].getAttribute('aria-rowindex'), '993');
    assert.ok(host.querySelector('[role="rowheader"]'));
    const cells = host.querySelectorAll('[role="gridcell"]');
    assert.ok(cells.length > 0);
    assert.equal(cells[0].getAttribute('aria-colindex'), '1');
});

test('aria-selected tracks the current selection', () => {
    const h = makeHarness();
    h.api.setSelectionTo(1000, 3, false);
    const cells = h.gridHostEl.querySelectorAll('[role="gridcell"]');
    const selected = Array.from(cells).filter((cell) => cell.getAttribute('aria-selected') === 'true');
    assert.equal(selected.length, 1);
    assert.equal(selected[0].getAttribute('aria-rowindex'), '1001');
    assert.equal(selected[0].getAttribute('aria-colindex'), '4');
});

test('busy state and grid roles are wired in chrome and grid source', () => {
    const surface = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url), 'utf8');
    const grid = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');
    const helpers = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/helpers.js', import.meta.url), 'utf8');
    assert.match(surface, /gridHost\.setAttribute\('aria-busy', 'true'\)/);
    assert.match(surface, /plexisum-a11y-rows/);
    assert.match(grid, /role', 'gridcell'/);
    assert.match(grid, /role', 'rowheader'/);
    assert.match(grid, /function renderVirtualRows\(/);
    assert.match(helpers, /export function computeVisibleWindow\(/);
});

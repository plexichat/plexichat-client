// Perf regression: the PlexiSum accessibility virtual grid rebuilt every
// visible row (and every cell in it) on each scroll frame. BEFORE a one-row
// scroll recreated the whole slice; AFTER overlapping rows are reused and only
// the rows entering the window are created. Scalar counters only: no DOM
// deep-diff, no timing assertions.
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

let frames = [];
let nextHandle = 1;
globalThis.requestAnimationFrame = (cb) => {
    const handle = nextHandle++;
    frames.push({ handle, cb });
    return handle;
};
globalThis.cancelAnimationFrame = (handle) => {
    frames = frames.filter((f) => f.handle !== handle);
};
window.requestAnimationFrame = globalThis.requestAnimationFrame;
window.cancelAnimationFrame = globalThis.cancelAnimationFrame;
function flushFrames() {
    const pending = frames;
    frames = [];
    for (const f of pending) f.cb();
    return pending.length;
}

const { installGrid } = await import('../../src/js/suite/apps/plexisum/workspace/grid.js');
const { computeVisibleWindow } = await import('../../src/js/suite/apps/plexisum/workspace/helpers.js');

function harness(scrollTop = 24000) {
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
    gridHostEl.setAttribute('role', 'grid');
    gridHostEl.setAttribute('aria-busy', 'true');
    let currentScroll = scrollTop;
    Object.defineProperty(gridHostEl, 'clientHeight', {
        configurable: true, get() { return 600; },
    });
    Object.defineProperty(gridHostEl, 'scrollTop', {
        configurable: true,
        get() { return currentScroll; },
        set(v) { currentScroll = v; },
    });
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    const host = gridHostEl.querySelector('.plexisum-a11y-rows');
    return {
        state, api, gridHostEl, host,
        setScroll(v) { currentScroll = v; },
        scroll() { gridHostEl.dispatchEvent(new window.Event('scroll')); },
    };
}

/** Count row insertions into the a11y host (creation path, not the pool). */
function countRowInserts(host) {
    let inserts = 0;
    const realAppend = host.appendChild.bind(host);
    host.appendChild = (node) => { inserts += 1; return realAppend(node); };
    const realInsert = host.insertBefore.bind(host);
    host.insertBefore = (node, reference) => { inserts += 1; return realInsert(node, reference); };
    return () => inserts;
}

function expectedWindow(scrollTop) {
    return computeVisibleWindow({
        scrollTop, viewportHeight: 600, rowHeight: 24, totalRows: 1_000_000, overscan: 8,
    });
}

function assertRowsCoverWindow(host, scrollTop) {
    const view = expectedWindow(scrollTop);
    assert.equal(host.children.length, view.count, 'row count matches the viewport window');
    for (let i = 0; i < host.children.length; i += 1) {
        assert.equal(
            host.children[i].getAttribute('aria-rowindex'),
            String(view.startRow + i + 1),
            'rows stay ordered and contiguous after reuse',
        );
    }
}

test('a one-row scroll reuses the overlapping rows and creates one row', () => {
    const h = harness(24000);
    const before = Array.from(h.host.children);
    const inserts = countRowInserts(h.host);
    h.setScroll(24024);
    h.scroll();
    assert.equal(inserts(), 0, 'no row is created inside the scroll burst');
    assert.equal(flushFrames(), 1, 'the burst queues exactly one frame');
    assert.equal(inserts(), 1, 'only the row entering the window is created');
    assert.equal(h.host.children.length, before.length, 'the slice size is unchanged');
    assert.ok(h.host.children[0] === before[1], 'the first kept row is the same node');
    assert.ok(h.host.children[h.host.children.length - 2] === before[before.length - 1],
        'the last kept row is the same node');
    assert.ok(h.host.children[h.host.children.length - 1] !== before[before.length - 1],
        'the new bottom row is fresh');
    assertRowsCoverWindow(h.host, 24024);
});

test('a ten-row scroll creates ten rows instead of rebuilding the slice', () => {
    const h = harness(24000);
    const before = Array.from(h.host.children);
    const inserts = countRowInserts(h.host);
    h.setScroll(24000 + 24 * 10);
    h.scroll();
    assert.equal(flushFrames(), 1);
    assert.equal(inserts(), 10, 'exactly the ten rows entering the window are created');
    assert.ok(inserts() < before.length / 2, 'far fewer rows than a full rebuild');
    assert.ok(h.host.children[0] === before[10], 'all ten overlapped rows were reused');
    assertRowsCoverWindow(h.host, 24000 + 240);
});

test('scrolling up inserts the new rows ahead of the reused ones', () => {
    const h = harness(24000);
    const before = Array.from(h.host.children);
    const inserts = countRowInserts(h.host);
    h.setScroll(24000 - 24);
    h.scroll();
    assert.equal(flushFrames(), 1);
    assert.equal(inserts(), 1, 'one row enters at the top');
    assert.ok(h.host.children[0] !== before[0], 'the new top row is fresh');
    assert.ok(h.host.children[1] === before[0], 'the old first row moved down one slot');
    assertRowsCoverWindow(h.host, 24000 - 24);
});

test('a scroll event that does not move the window inserts nothing', () => {
    const h = harness(24000);
    const inserts = countRowInserts(h.host);
    // Horizontal scroll (or a clamped edge) fires 'scroll' without moving
    // scrollTop: the computed window is unchanged and must stay a memo hit.
    h.scroll();
    assert.equal(flushFrames(), 1);
    assert.equal(inserts(), 0, 'same window is a memo hit');
});

test('a reused row re-syncs its cell labels from the current data', () => {
    const h = harness(24000);
    h.state.cells.set(1000 * 16384 + 3, { value_type: 'number', value: 42 });
    h.setScroll(24024);
    h.scroll();
    assert.equal(flushFrames(), 1);
    const cell = h.host.querySelector('[role="row"][aria-rowindex="1001"] > [role="gridcell"][aria-colindex="4"]');
    assert.equal(cell.getAttribute('aria-label'), 'D1001 42', 'kept row shows the new value');
});

test('a selection change rebuilds the rows so aria-selected stays correct', () => {
    const h = harness(24000);
    const inserts = countRowInserts(h.host);
    h.api.setSelectionTo(1002, 5, false);
    assert.equal(inserts(), h.host.children.length, 'the whole slice is rebuilt for a new shape');
    const selected = Array.from(h.host.querySelectorAll('[role="gridcell"]'))
        .filter((cell) => cell.getAttribute('aria-selected') === 'true');
    assert.equal(selected.length, 1, 'exactly one cell is selected');
    assert.equal(selected[0].getAttribute('aria-rowindex'), '1003');
    assert.equal(selected[0].getAttribute('aria-colindex'), '6');
});

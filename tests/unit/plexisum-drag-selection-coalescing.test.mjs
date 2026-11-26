// Perf regression: PlexiSum workspace-grid drag selection and fill preview
// must coalesce their layout reads and DOM writes into one animation frame.
// Scalar / attribute assertions only (no happy-dom DOM deep-diff).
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
function flushFrames() {
    const pending = frames;
    frames = [];
    for (const f of pending) f.cb();
    return pending.length;
}

const { installGrid } = await import('../../src/js/suite/apps/plexisum/workspace/grid.js');

function harness(seed = []) {
    frames = [];
    const fillCalls = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
    };
    for (const [r, c, value] of seed) {
        state.cells.set(r * 16384 + c, { value_type: typeof value === 'number' ? 'number' : 'text', value });
    }
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {},
    };
    const root = document.createElement('div');
    const gridHostEl = document.createElement('div');
    let rectReads = 0;
    gridHostEl.getBoundingClientRect = () => { rectReads += 1; return { left: 100, top: 50, width: 800, height: 600 }; };
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    api.applyCellValues = (entries, options) => { fillCalls.push([entries, options]); };
    // The overlay is created lazily on first render; create it before
    // capturing the node so tests never read a null style/classList.
    api.renderSelectionOverlay();
    const overlay = gridHostEl.querySelector('.plexisum-selection-overlay');
    frames = [];
    return { state, api, root, gridHostEl, overlay, rectReads: () => rectReads, fillCalls };
}

function point(row, column) {
    return { clientX: 100 + 48 + column * 96 + 10, clientY: 50 + 24 + row * 24 + 10 };
}
function mouse(type, target, p) {
    target.dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX: p.clientX, clientY: p.clientY,
    }));
}
function move(p) {
    document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: p.clientX, clientY: p.clientY }));
}
function up() {
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
}

test('a 25-event drag-selection burst queues one frame and defers overlay writes', () => {
    const h = harness();
    mouse('mousedown', h.gridHostEl, point(0, 0));
    const beforeStyle = h.overlay.style.left;
    const readsAtStart = h.rectReads();
    for (let i = 1; i <= 25; i += 1) move(point(2, i % 5));
    assert.equal(frames.length, 1, 'one rAF for the whole burst');
    assert.equal(h.overlay.style.left, beforeStyle, 'no overlay style write inside the burst');
    assert.equal(h.rectReads(), readsAtStart, 'no layout read inside the burst (rect cached at drag start)');
    assert.equal(h.state.selectedRange.endColumn, 0, 'last event column 0 (25 % 5 === 0)');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.overlay.style.left, `${48 + 0 * 96}px`, 'overlay reflects the last event after the frame');
    up();
    assert.equal(frames.length, 0, 'mouseup leaves no pending frame');
});

test('drag selection last move wins after the coalesced frame', () => {
    const h = harness();
    mouse('mousedown', h.gridHostEl, point(0, 0));
    move(point(3, 4));
    move(point(7, 9));
    assert.equal(frames.length, 1, 'one frame for two moves');
    assert.equal(h.state.selectedRange.endRow, 7, 'state math stays per-event');
    assert.equal(h.overlay.style.top, `${24 + 0 * 24}px`, 'overlay not written before the frame');
    flushFrames();
    assert.equal(h.overlay.style.top, `${24 + 7 * 24}px`, 'final overlay uses the last move');
    up();
});

test('mouseup cancels a pending selection frame and paints the final overlay once', () => {
    const h = harness();
    mouse('mousedown', h.gridHostEl, point(0, 0));
    move(point(1, 1));
    move(point(2, 2));
    assert.equal(frames.length, 1, 'one frame queued by the burst');
    up();
    assert.equal(frames.length, 0, 'pending frame canceled on mouseup');
    assert.equal(h.overlay.style.left, `${48 + 2 * 96}px`, 'final overlay applied directly');
});

test('a 25-event fill-preview burst queues one frame and defers the class write', () => {
    const h = harness([[0, 0, 1], [1, 0, 2]]);
    h.api.selectRange(0, 0, 1, 0);
    const handle = h.gridHostEl.querySelector('.plexisum-fill-handle');
    mouse('mousedown', handle, point(0, 0));
    const readsAtStart = h.rectReads();
    for (let i = 1; i <= 25; i += 1) move(point(i + 1, 0));
    assert.equal(frames.length, 1, 'one rAF for the whole burst');
    assert.equal(h.overlay.classList.contains('is-fill-preview'), false, 'no preview class inside the burst');
    assert.equal(h.rectReads(), readsAtStart, 'no layout read inside the burst (rect cached at drag start)');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.overlay.classList.contains('is-fill-preview'), true, 'preview class applied after the frame');
    up();
    assert.equal(h.overlay.classList.contains('is-fill-preview'), false, 'preview class removed on mouseup');
    assert.equal(h.fillCalls.length, 1, 'exactly one fill applied');
    assert.equal(h.fillCalls[0][0].length, 25, 'last fill target preserved');
});

// Perf regression: PlexiSum column/row resize drags must coalesce their
// engine size writes and CSS custom-property writes into one animation frame.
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

// Deterministic rAF/cAF stubs: capture callbacks instead of painting.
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

function harness() {
    frames = [];
    const engineCalls = [];
    const state = {
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
        univerHandle: {
            setColumnWidths: (entries) => engineCalls.push(['col', entries]),
            setRowHeights: (entries) => engineCalls.push(['row', entries]),
        },
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: (r, c) => { state.selectedRow = r; state.selectedColumn = c; },
        setBusy() {}, setStatus() {},
    };
    const root = document.createElement('div');
    const columnHeaders = document.createElement('div');
    const rowHeaders = document.createElement('div');
    rowHeaders.className = 'plexisum-row-headers';
    const gridHostEl = document.createElement('div');
    root.append(columnHeaders, rowHeaders, gridHostEl);
    const element = () => document.createElement('div');
    installGrid({
        state, api, root, columnHeaders, gridHostEl,
        revision: element(), formulaBar: element(), sheetTabs: element(),
        statusEl: element(), gridLoading: element(), live: {},
    });
    api.renderColumnHeaderStrip();
    api.renderRowHeaderStrip();
    document.documentElement.style.removeProperty('--plexisum-col-2-width');
    frames = [];
    engineCalls.length = 0;
    return { state, api, columnHeaders, rowHeaders, engineCalls };
}

function mouse(type, target, clientX, clientY) {
    target.dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX, clientY,
    }));
}

function move(clientX, clientY) {
    document.dispatchEvent(new window.MouseEvent('mousemove', {
        bubbles: true, clientX, clientY,
    }));
}

test('a 25-event column resize burst queues one frame and defers all writes', () => {
    const h = harness();
    const grip = h.columnHeaders.querySelectorAll('.plexisum-col-resize-grip')[2];
    mouse('mousedown', grip, 100, 10);
    for (let i = 0; i < 25; i += 1) move(100 + i * 4, 10);
    assert.equal(frames.length, 1, 'one rAF for the whole burst');
    assert.equal(h.engineCalls.length, 0, 'no engine write inside the burst');
    assert.equal(h.state.columnWidths.get(2), undefined, 'width not committed before the frame');
    assert.equal(document.documentElement.style.getPropertyValue('--plexisum-col-2-width'), '', 'no CSS write before the frame');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.state.columnWidths.get(2), 192, 'final width preserved (last event wins)');
    assert.equal(h.engineCalls.length, 1, 'one engine write for the burst');
    assert.deepEqual(h.engineCalls[0][1], [{ column: 2, width: 192 }]);
    assert.equal(document.documentElement.style.getPropertyValue('--plexisum-col-2-width'), '192px', 'one CSS write for the burst');
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
});

test('a 25-event row resize burst queues one frame and one engine write', () => {
    const h = harness();
    const grip = h.rowHeaders.querySelectorAll('.plexisum-row-resize-grip')[3];
    mouse('mousedown', grip, 10, 50);
    for (let i = 0; i < 25; i += 1) move(10, 50 + i * 2);
    assert.equal(frames.length, 1, 'one rAF for the whole burst');
    assert.equal(h.engineCalls.length, 0, 'no engine write inside the burst');
    assert.equal(h.state.rowHeights.get(3), undefined, 'height not committed before the frame');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.state.rowHeights.get(3), 72, 'final height preserved');
    assert.equal(h.engineCalls.length, 1, 'one engine write for the burst');
    assert.deepEqual(h.engineCalls[0][1], [{ row: 3, height: 72 }]);
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
});

test('mouseup cancels a pending frame and applies the final size once', () => {
    const h = harness();
    const grip = h.columnHeaders.querySelectorAll('.plexisum-col-resize-grip')[2];
    mouse('mousedown', grip, 100, 10);
    move(140, 10);
    move(180, 10);
    assert.equal(frames.length, 1, 'one frame queued by the burst');
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    assert.equal(frames.length, 0, 'pending frame canceled on mouseup');
    assert.equal(h.state.columnWidths.get(2), 176, 'final width applied directly');
    assert.equal(h.engineCalls.length, 1, 'exactly one engine write');
    assert.equal(document.documentElement.style.getPropertyValue('--plexisum-col-2-width'), '176px', 'final CSS write applied');
});

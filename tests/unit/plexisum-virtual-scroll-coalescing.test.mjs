// Perf regression: the PlexiSum workspace virtual-grid scroll handler must
// coalesce layout-reading renders into a single animation frame. BEFORE it
// called renderVirtualRows() directly on every scroll event, forcing a layout
// read (gridHostEl.scrollTop + clientHeight) per event. AFTER it schedules at
// most one rAF per burst. Scalar counters only: no happy-dom DOM deep-diff.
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

    // Count the layout reads that renderVirtualRows() performs per pass.
    let layoutReads = 0;
    let currentScroll = scrollTop;
    Object.defineProperty(gridHostEl, 'clientHeight', {
        configurable: true, get() { layoutReads += 1; return 600; },
    });
    Object.defineProperty(gridHostEl, 'scrollTop', {
        configurable: true,
        get() { layoutReads += 1; return currentScroll; },
        set(v) { currentScroll = v; },
    });

    const element = () => document.createElement('div');
    installGrid({
        state, api, root, gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    return {
        gridHostEl, state, api,
        layoutReads: () => layoutReads,
        resetReads: () => { layoutReads = 0; },
        setScroll: (v) => { currentScroll = v; },
    };
}

function scroll(h, count = 1) {
    for (let i = 0; i < count; i += 1) {
        h.gridHostEl.dispatchEvent(new window.Event('scroll'));
    }
}

test('a 25-event virtual-grid scroll burst queues one frame and no layout reads', () => {
    const h = harness();
    frames = [];
    h.resetReads();
    scroll(h, 25);
    assert.equal(frames.length, 1, '25 scroll events queue exactly one frame');
    assert.equal(h.layoutReads(), 0, 'no layout read inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.layoutReads(), 2, 'exactly one layout pass (scrollTop + clientHeight)');
});

test('a later burst schedules a fresh frame after the first is flushed', () => {
    const h = harness();
    frames = [];
    h.resetReads();
    scroll(h);
    assert.equal(frames.length, 1);
    scroll(h);
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(h.layoutReads(), 2, 'one layout pass for the frame');
    assert.equal(frames.length, 0);
    h.setScroll(26000);
    scroll(h);
    assert.equal(frames.length, 1, 'a new burst schedules a fresh frame');
    assert.equal(h.layoutReads(), 2, 'no layout read before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(h.layoutReads(), 4, 'second burst produces a second layout pass');
});

test('source shows rAF coalescing for the virtual grid scroll handler', () => {
    const grid = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8',
    );
    assert.match(grid, /addEventListener\?\.\('scroll', \(\) => \{/);
    assert.match(grid, /if \(scrollFrame\) return;/);
    assert.match(grid, /scrollFrame = scheduleFrame\(\(\) => \{/);
    assert.match(grid, /renderVirtualRows\(\);/);
});

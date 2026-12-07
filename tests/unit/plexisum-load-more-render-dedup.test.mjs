// Perf regression: renderLoadMore() is called at the end of every
// loadViewport(), and loadViewport() also runs after presence/remote deltas
// that leave the load-more bar's bounds unchanged. The bar was torn down and
// rebuilt on every such pass. The strip is a pure function of the bounds
// below, so a duplicate pass must not mount a new bar. This test counts host
// appends as a scalar only; it never deep-diffs DOM objects (happy-dom
// deep-diff OOMs in this repo).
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

function harness() {
    const state = {
        cells: new Map(), rowCount: 10, columnCount: 10,
        hasMore: true, serverRowCount: 60, serverColumnCount: 26,
        filters: [], selectedRow: 0, selectedColumn: 0,
        columnWidths: new Map(), rowHeights: new Map(), sheetColors: new Map(),
    };
    const api = {
        cellKey: (r, c) => `${r}:${c}`,
        selectCell() {}, setBusy() {}, setStatus() {},
    };
    const root = document.createElement('div');
    const gridHostEl = document.createElement('div');
    gridHostEl.setAttribute('role', 'grid');
    Object.defineProperty(gridHostEl, 'clientHeight', { value: 600, configurable: true });
    const el = () => document.createElement('div');
    installGrid({
        state, api, root, gridHostEl,
        revision: el(), formulaBar: el(), columnHeaders: el(), sheetTabs: el(),
        statusEl: el(), gridLoading: el(), live: {},
    });
    const realAppend = gridHostEl.appendChild.bind(gridHostEl);
    let appends = 0;
    gridHostEl.appendChild = (node) => { appends += 1; return realAppend(node); };
    api.renderLoadMore();
    const baseline = appends;
    appends = 0;
    return {
        state, api, gridHostEl, baseline,
        get appends() { return appends; },
    };
}

test('an unchanged bounds model does not rebuild the load-more strip', () => {
    const h = harness();
    assert.equal(h.baseline, 1, 'first render mounts the load-more bar');
    assert.equal(h.gridHostEl.querySelectorAll('.plexisum-load-more button').length, 2,
        'baseline mounts a row and a column button');
    h.api.renderLoadMore();  // remote delta, bounds unchanged
    h.api.renderLoadMore();  // presence tick, bounds unchanged
    assert.equal(h.appends, 0, 'identical bounds must not append a new bar');
    assert.equal(h.gridHostEl.querySelectorAll('.plexisum-load-more').length, 1,
        'mounted bar count is unchanged');
});

test('a real bounds change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.serverRowCount = 80;
    h.api.renderLoadMore();
    assert.equal(h.appends, 1, 'changed total rebuilds the bar once');
    assert.match(h.gridHostEl.querySelector('.plexisum-load-more').textContent, /80 total/,
        'the new total is painted');
});

test('an externally removed strip forces a rebuild', () => {
    const h = harness();
    h.gridHostEl.querySelector('.plexisum-load-more').remove();
    h.api.renderLoadMore();
    assert.equal(h.appends, 1, 'a removed bar cannot reuse the memoized key');
});

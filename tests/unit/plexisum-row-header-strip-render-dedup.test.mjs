// Perf regression: renderRowHeaderStrip() rebuilt every row-header node (up to
// 200, each with a resize grip and mousedown handler) on every call, even when
// the rendered row count was unchanged. The strip is a pure function of
// state.rowCount, so a duplicate render must mount nothing. This test counts
// host appends as a scalar only; it never deep-diffs DOM objects (happy-dom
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
        cells: new Map(), rowCount: 60, columnCount: 20, filters: [],
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 0, activeSheetId: null, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell() {}, setBusy() {}, setStatus() {},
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

    let appends = 0;
    const realAppend = rowHeaders.appendChild.bind(rowHeaders);
    rowHeaders.appendChild = (node) => { appends += 1; return realAppend(node); };

    api.renderRowHeaderStrip();
    const baseline = appends;
    appends = 0;
    return { state, api, rowHeaders, baseline, get appends() { return appends; } };
}

test('an unchanged row count does not rebuild the row-header strip', () => {
    const h = harness();
    assert.equal(h.baseline, 60, 'first render mounts one header per row');
    // Viewport reloads after presence/remote deltas leave rowCount unchanged.
    h.api.renderRowHeaderStrip();
    h.api.renderRowHeaderStrip();
    assert.equal(h.appends, 0, 'identical row count must not append any header');
    assert.equal(h.rowHeaders.querySelectorAll('.plexisum-row-header').length, 60,
        'mounted header count is unchanged');
});

test('a real row-count change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.rowCount = 12;
    h.api.renderRowHeaderStrip();
    assert.equal(h.appends, 12, 'one header appended per rendered row');
    assert.equal(h.rowHeaders.querySelectorAll('.plexisum-row-header').length, 12,
        'the shorter strip is painted');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    h.rowHeaders.innerHTML = '';
    h.api.renderRowHeaderStrip();
    assert.equal(h.appends, 60, 'a cleared strip cannot reuse the memoized key');
});

// Regression: the PlexiSum local-viewer sheet-tab strip was rebuilt from
// scratch on every loadSheet()/renderSheetTabs() call, even when the sheet
// model and the active sheet were unchanged. Cursor/dirty/selection updates
// share that reload path, so they churned the whole tab strip and rebound
// every tab handler. This test counts strip rebuilds as a scalar only; it
// never deep-diffs DOM objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installRender } = await import('../../src/js/suite/apps/plexisum/local-viewer/render.js');

function harness() {
    const state = {
        activeSheetId: 's1',
        sheets: [
            { id: 's1', name: 'Alpha' },
            { id: 's2', name: 'Beta' },
            { id: 's3', name: 'Gamma', hidden: true },
        ],
        cells: new Map(),
        dirty: false,
        selected: { row: 0, column: 0 },
        anchor: { row: 0, column: 0 },
    };
    const sheetTabs = document.createElement('div');
    let appends = 0;
    const realAppend = sheetTabs.appendChild.bind(sheetTabs);
    sheetTabs.appendChild = (node) => { appends += 1; return realAppend(node); };
    const api = {};
    installRender({
        handle: {}, state, runtime: {}, cellEls: new Map(),
        banner: document.createElement('div'), title: document.createElement('div'),
        address: document.createElement('div'), input: document.createElement('input'),
        sheetTabs, gridWrap: document.createElement('div'), api, live: {},
    });
    return { state, api, sheetTabs, get appends() { return appends; } };
}

test('unchanged sheet model does not rebuild the local sheet-tab strip', () => {
    const h = harness();
    h.api.renderSheetTabs();
    const first = h.appends;
    assert.ok(first > 0, 'first render mounts one button per sheet');

    // Cursor movement and the dirty flag must not churn tab DOM.
    h.state.dirty = true;
    h.state.selected = { row: 12, column: 7 };
    h.api.renderSheetTabs();
    assert.equal(h.appends, first, 'identical tab signature must not rebuild the strip');
});

test('a real sheet-model change rebuilds exactly once', () => {
    const h = harness();
    h.api.renderSheetTabs();
    const first = h.appends;
    h.state.activeSheetId = 's2';
    h.api.renderSheetTabs();
    assert.equal(h.appends, first * 2, 'switching the active sheet rebuilds once');

    h.state.sheets[1].name = 'Beta renamed';
    h.api.renderSheetTabs();
    assert.equal(h.appends, first * 3, 'a sheet rename rebuilds once');

    h.state.sheets[2].hidden = false;
    h.api.renderSheetTabs();
    assert.equal(h.appends, first * 4, 'a visibility change rebuilds once');
});

test('an externally cleared tab container forces a rebuild', () => {
    const h = harness();
    h.api.renderSheetTabs();
    const first = h.appends;
    h.sheetTabs.innerHTML = '';
    h.api.renderSheetTabs();
    assert.equal(h.appends, first * 2, 'a cleared strip cannot reuse the memoized signature');
});

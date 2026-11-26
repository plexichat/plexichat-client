// Perf regression: the PlexiSum local-viewer toolbar/info strip (the workbook
// title in the toolbar plus the local-file dirty banner) was rewritten with
// textContent on every updateDirtyUi() call. Cell edits, autosave and sheet
// reloads share that path and frequently leave both values byte-identical, so
// the second and later edits churned the two text nodes for nothing. The strip
// is a pure function of (dirty, workbook title); an identical repaint must
// write nothing. This test counts textContent writes (scalars only) and never
// deep-diffs happy-dom objects (512 MB OOM here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installRender } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/render.js'
);

function harness() {
    const state = {
        activeSheetId: 's1',
        sheets: [{ id: 's1', name: 'Alpha' }],
        cells: new Map(),
        dirty: false,
        selected: { row: 0, column: 0 },
        anchor: { row: 0, column: 0 },
    };
    const handle = { workbook: { title: 'Budget' } };
    const banner = document.createElement('div');
    const title = document.createElement('strong');
    const api = {};
    installRender({
        handle, state, runtime: {}, cellEls: new Map(),
        banner, title,
        address: document.createElement('div'),
        input: document.createElement('input'),
        sheetTabs: document.createElement('div'),
        gridWrap: document.createElement('div'),
        api, live: {},
    });
    let writes = 0;
    for (const el of [banner, title]) {
        let desc;
        let p = el;
        while (p && !(desc = Object.getOwnPropertyDescriptor(p, 'textContent'))) {
            p = Object.getPrototypeOf(p);
        }
        if (!desc || typeof desc.set !== 'function') throw new Error('textContent accessor not found');
        Object.defineProperty(el, 'textContent', {
            configurable: true,
            get() { return desc.get.call(this); },
            set(v) { writes += 1; return desc.set.call(this, v); },
        });
    }
    return { handle, state, api, banner, title, get writes() { return writes; } };
}

test('an unchanged toolbar/info model does not rewrite the strip', () => {
    const h = harness();
    h.api.updateDirtyUi();
    assert.equal(h.writes, 2, 'first paint writes banner and title once');
    assert.match(h.banner.textContent, /Opened locally/);
    assert.equal(h.title.textContent, 'Budget · local file');

    // Repeated cell edits / autosave ticks keep dirty === true and the title
    // unchanged; none of them may rewrite either node.
    h.state.dirty = true;
    h.api.updateDirtyUi();
    assert.equal(h.writes, 4, 'the dirty transition repaints once');
    h.api.updateDirtyUi();
    h.api.updateDirtyUi();
    assert.equal(h.writes, 4, 'identical repaints write nothing');
    assert.match(h.banner.textContent, /Local edits are stored/);
});

test('a changed title or dirty flag repaints exactly once', () => {
    const h = harness();
    h.api.updateDirtyUi();
    h.handle.workbook.title = 'Forecast';
    h.api.updateDirtyUi();
    assert.equal(h.writes, 4, 'a title change repaints once');
    assert.equal(h.title.textContent, 'Forecast · local file');
    h.api.updateDirtyUi();
    assert.equal(h.writes, 4, 'unchanged again is skipped');

    h.state.dirty = true;
    h.api.updateDirtyUi();
    assert.equal(h.writes, 6, 'a dirty transition repaints once');
    assert.equal(h.title.textContent, 'Forecast · local file · unsaved changes');
});

test('externally cleared nodes force a full repaint', () => {
    const h = harness();
    h.api.updateDirtyUi();
    h.banner.textContent = '';
    h.title.textContent = '';
    const before = h.writes;
    h.api.updateDirtyUi();
    assert.equal(h.writes, before + 2, 'cleared nodes cannot reuse the memoized key');
    assert.match(h.banner.textContent, /Opened locally/);
    assert.equal(h.title.textContent, 'Budget · local file');
});

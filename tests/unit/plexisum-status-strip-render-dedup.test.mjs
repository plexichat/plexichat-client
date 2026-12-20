// Perf regression: setStatus() tore down and re-appended the PlexiSum status
// strip on every call. loadViewport() re-runs after presence/sync/remote deltas
// and paints the same "Loaded N cells at revision R" message when the viewport
// is unchanged, so identical frames re-parsed and re-appended the span for
// nothing. The strip is a pure function of (message, tone); an identical
// repaint must append nothing. This test counts statusEl.appendChild calls
// (scalars only) and never deep-diffs happy-dom objects (512 MB OOM here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
        cells: new Map(), rowCount: 12, columnCount: 8, filters: [],
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 7, activeSheetId: null, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell() {}, setBusy() {}, setStatus() {},
    };
    const statusEl = document.createElement('div');
    statusEl.className = 'plexisum-statusbar';
    statusEl.setAttribute('role', 'status');
    const gridHostEl = document.createElement('div');
    const root = document.createElement('div');
    root.append(gridHostEl, statusEl);
    const element = () => document.createElement('div');
    installGrid({
        state, api, root,
        columnHeaders: element(), gridHostEl,
        revision: element(), formulaBar: element(), sheetTabs: element(),
        statusEl, gridLoading: element(), live: {},
    });

    let appends = 0;
    const realAppend = statusEl.appendChild.bind(statusEl);
    statusEl.appendChild = (node) => { appends += 1; return realAppend(node); };
    return { api, statusEl, get appends() { return appends; } };
}

test('an unchanged status message does not rebuild the strip', () => {
    const h = harness();
    h.api.setStatus('Loaded 5 cells at revision 7');
    assert.equal(h.appends, 1, 'first status paints one text node');
    const first = h.statusEl.firstElementChild;

    // Presence/sync/remote frames leave the viewport message byte-identical.
    h.api.setStatus('Loaded 5 cells at revision 7');
    h.api.setStatus('Loaded 5 cells at revision 7');
    assert.equal(h.appends, 1, 'identical status must not append again');
    assert.ok(h.statusEl.firstElementChild === first, 'status node is reused');
    assert.equal(h.statusEl.childElementCount, 1, 'strip still has one node');
});

test('a changed message reuses the retained live text node', () => {
    const h = harness();
    h.api.setStatus('Loaded 5 cells at revision 7');
    const painted = h.statusEl.firstElementChild;
    const appends = h.appends;
    h.api.setStatus('Loaded 6 cells at revision 8');
    assert.equal(h.appends, appends, 'a different message must not append another node');
    assert.ok(h.statusEl.firstElementChild === painted, 'the live text node is retained');
    assert.equal(h.statusEl.textContent, 'Loaded 6 cells at revision 8');
});

test('a changed tone updates the class without replacing the live text node', () => {
    const h = harness();
    h.api.setStatus('Saved', 'success');
    const painted = h.statusEl.firstElementChild;
    const appends = h.appends;
    assert.ok(h.statusEl.classList.contains('is-success'));
    h.api.setStatus('Saved', 'error');
    assert.equal(h.appends, appends, 'tone change must not append another node');
    assert.ok(h.statusEl.firstElementChild === painted, 'the live text node is retained');
    assert.ok(h.statusEl.classList.contains('is-error'));
    assert.ok(!h.statusEl.classList.contains('is-success'));
});

test('the status strip declares a named atomic polite region', () => {
    const source = readFileSync(
        new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /statusBar\.setAttribute\('role', 'status'\)/,
        'the autosave strip is a status region');
    assert.match(source, /statusBar\.setAttribute\('aria-live', 'polite'\)/,
        'autosave copy is announced politely');
    assert.match(source, /statusBar\.setAttribute\('aria-atomic', 'true'\)/,
        'the whole message is announced as one unit');
});

test('an externally cleared strip is rebuilt', () => {
    const h = harness();
    h.api.setStatus('Loaded 5 cells at revision 7');
    h.statusEl.innerHTML = '';
    const before = h.appends;
    h.api.setStatus('Loaded 5 cells at revision 7');
    assert.equal(h.appends, before + 1, 'a cleared strip cannot reuse the memoized key');
    assert.equal(h.statusEl.childElementCount, 1);
});

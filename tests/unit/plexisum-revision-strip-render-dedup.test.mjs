// Perf regression: updateRevisionLabel() rewrote the PlexiSum toolbar revision
// strip (textContent + aria-label) on every loadViewport() pass. Presence, sync
// and remote-delta frames re-run loadViewport() with an unchanged revision
// watermark, so those frames churned the same two writes for nothing. The strip
// is a pure function of state.revision; an identical repaint must write nothing.
// This test counts textContent writes and setAttribute calls (scalars only) and
// never deep-diffs happy-dom objects (512 MB OOM here).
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
        cells: new Map(), rowCount: 12, columnCount: 8, filters: [],
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        revision: 7, activeSheetId: null, busy: false, canEdit: true,
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell() {}, setBusy() {}, setStatus() {},
    };
    const revision = document.createElement('span');
    revision.className = 'plexisum-revision';
    revision.setAttribute('role', 'status');
    const element = () => document.createElement('div');
    installGrid({
        state, api, root: element(), revision,
        columnHeaders: element(), gridHostEl: element(),
        formulaBar: element(), sheetTabs: element(),
        statusEl: element(), gridLoading: element(), live: {},
    });

    let textWrites = 0;
    let attrWrites = 0;
    let desc = null;
    for (let p = revision; p && !desc; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, 'textContent');
        if (d && typeof d.set === 'function') desc = d;
    }
    assert.ok(desc, 'textContent accessor found');
    Object.defineProperty(revision, 'textContent', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(v) { textWrites += 1; return desc.set.call(this, v); },
    });
    const realSetAttribute = revision.setAttribute.bind(revision);
    revision.setAttribute = (name, value) => {
        if (name !== 'style') attrWrites += 1;
        return realSetAttribute(name, value);
    };
    return {
        api, state, revision,
        get writes() { return textWrites + attrWrites; },
    };
}

test('an unchanged revision repaints nothing', () => {
    const h = harness();
    h.api.updateRevisionLabel();
    assert.equal(h.writes, 2, 'first paint writes text and aria-label once');
    assert.equal(h.revision.textContent, 'Rev 7');
    assert.equal(h.revision.getAttribute('aria-label'), 'Revision 7');

    // Presence/sync/remote frames re-run loadViewport with the same watermark.
    h.api.updateRevisionLabel();
    h.api.updateRevisionLabel();
    assert.equal(h.writes, 2, 'identical repaints write nothing');
});

test('a changed revision repaints exactly once', () => {
    const h = harness();
    h.api.updateRevisionLabel();
    h.state.revision = 8;
    h.api.updateRevisionLabel();
    assert.equal(h.writes, 4, 'a revision change repaints once');
    assert.equal(h.revision.textContent, 'Rev 8');
    assert.equal(h.revision.getAttribute('aria-label'), 'Revision 8');
    h.api.updateRevisionLabel();
    assert.equal(h.writes, 4, 'unchanged again is skipped');
});

test('an externally cleared node forces a full repaint', () => {
    const h = harness();
    h.api.updateRevisionLabel();
    h.revision.textContent = '';
    h.revision.removeAttribute('aria-label');
    const before = h.writes;
    h.api.updateRevisionLabel();
    assert.equal(h.writes, before + 2, 'cleared node cannot reuse the memoized key');
    assert.equal(h.revision.textContent, 'Rev 7');
    assert.equal(h.revision.getAttribute('aria-label'), 'Revision 7');
});

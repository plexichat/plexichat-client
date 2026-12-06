// Perf regression: PlexiScribe's status bar is a DOM strip rebuilt with a
// single innerHTML assignment on every updateStatusBar() call. Editor ticks,
// autosave (which paints twice per flush), page-layout passes and find/replace
// frequently leave every painted value byte-identical, so those calls reparse
// and replace all six spans for nothing. The strip is a pure function of the
// fields below: an identical repaint must write nothing. This test counts
// innerHTML writes on the status element (scalars only) and never deep-diffs
// happy-dom objects (512 MB OOM here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { createPersistUi } = await import('../../src/js/plexiscribe/persist.js');

function harness() {
    document.body.innerHTML = '<div id="plexiscribe-modal-status"></div>';
    const state = {
        wordCount: 42,
        charCount: 256,
        currentPage: 2,
        pageCount: 5,
        zoom: 125,
        language: 'de-DE',
        dirty: false,
        saving: false,
        saveFailed: false,
    };
    const ui = createPersistUi({
        MODAL_ID: 'plexiscribe-modal',
        SNAPSHOT_INTERVAL_MS: 10000,
        state,
        $: (id) => document.getElementById(id),
        ensureOtClient() {},
    });
    const el = document.getElementById('plexiscribe-modal-status');
    let rebuilds = 0;
    let proto = Object.getPrototypeOf(el);
    let desc;
    while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, 'innerHTML'))) {
        proto = Object.getPrototypeOf(proto);
    }
    if (!desc || typeof desc.set !== 'function') throw new Error('innerHTML accessor not found');
    Object.defineProperty(el, 'innerHTML', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(value) { rebuilds += 1; return desc.set.call(this, value); },
    });
    return { state, ui, el, get rebuilds() { return rebuilds; } };
}

test('an unchanged status model does not rebuild the strip', () => {
    const h = harness();
    h.ui.updateStatusBar();
    assert.equal(h.rebuilds, 1, 'first paint writes once');
    const firstWords = h.el.querySelector('[data-status="words"]');

    // Editor/autosave ticks repaint the same model repeatedly.
    h.ui.updateStatusBar();
    h.ui.updateStatusBar();
    assert.equal(h.rebuilds, 1, 'identical model must not write again');
    assert.equal(h.el.querySelector('[data-status="words"]') === firstWords, true, 'span is reused');
    assert.equal(h.el.childElementCount, 6, 'strip still has all six spans');
});

test('a changed counter rebuilds the strip exactly once', () => {
    const h = harness();
    h.ui.updateStatusBar();
    h.state.wordCount = 99;
    h.ui.updateStatusBar();
    assert.equal(h.rebuilds, 2, 'a changed value writes a fresh strip');
    assert.match(h.el.textContent, /99 words/);
});

test('a changed save state rebuilds the strip and updates the tone', () => {
    const h = harness();
    h.ui.updateStatusBar();
    assert.ok(h.el.querySelector('[data-status="save"]').classList.contains('save-saved'));
    h.state.saving = true;
    h.ui.updateStatusBar();
    assert.equal(h.rebuilds, 2, 'save transition rebuilds once');
    assert.ok(h.el.querySelector('[data-status="save"]').classList.contains('save-pending'));
    assert.match(h.el.textContent, /Saving/);
});

test('an externally cleared strip is rebuilt', () => {
    const h = harness();
    h.ui.updateStatusBar();
    h.el.innerHTML = '';
    const before = h.rebuilds;
    h.ui.updateStatusBar();
    assert.equal(h.rebuilds, before + 1, 'a cleared strip cannot reuse the memoized key');
    assert.equal(h.el.childElementCount, 6);
});

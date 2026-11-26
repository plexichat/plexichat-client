import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createPersistUi } = await import('../../src/js/plexiscribe/persist.js');

function setup() {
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
    return { state, ui, el: document.getElementById('plexiscribe-modal-status') };
}

test('status bar shows counts, page, language, zoom and save state', () => {
    const { ui, el } = setup();
    ui.updateStatusBar();
    const text = el.textContent;
    assert.match(text, /42 words/);
    assert.match(text, /256 chars/);
    assert.match(text, /Page 2/);
    assert.match(text, /de-DE/);
    assert.match(text, /125%/);
    assert.match(text, /Saved/);
    assert.ok(el.querySelector('[data-status="save"]'), 'save state has a stable hook');
    assert.equal(el.querySelector('[data-status="save"]').getAttribute('aria-live'), 'polite');
});

test('save state reflects dirty, saving and failed states', () => {
    const { state, ui, el } = setup();
    const saveText = () => el.querySelector('[data-status="save"]').textContent;
    ui.updateStatusBar();
    assert.match(saveText(), /Saved/);

    state.dirty = true;
    ui.updateStatusBar();
    assert.match(saveText(), /Unsaved/);

    state.saving = true;
    ui.updateStatusBar();
    assert.match(saveText(), /Saving/);

    state.saving = false;
    state.dirty = false;
    state.saveFailed = true;
    ui.updateStatusBar();
    assert.match(saveText(), /failed/i);
});

test('status bar updates live as document counters change', () => {
    const { state, ui, el } = setup();
    ui.updateStatusBar();
    state.wordCount = 99;
    state.charCount = 700;
    state.currentPage = 3;
    state.zoom = 75;
    ui.updateStatusBar();
    const text = el.textContent;
    assert.match(text, /99 words/);
    assert.match(text, /700 chars/);
    assert.match(text, /Page 3/);
    assert.match(text, /75%/);
});

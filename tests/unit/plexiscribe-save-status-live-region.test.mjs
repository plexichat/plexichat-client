/**
 * A11y regression: updateStatusBar() rebuilds its innerHTML on every save
 * transition, so the inline aria-live span is destroyed and recreated instead
 * of mutating in place. Screen readers never observe a text change and stay
 * silent through Saving... / Saved / Save failed. The save-state copy is now
 * mirrored into ONE persistent, visually-hidden polite live region that
 * survives status-bar re-renders. Scalar / attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createPersistUi } = await import('../../src/js/plexiscribe/persist.js');
const { SAVE_LIVE_REGION_ID } = await import('../../src/js/plexiscribe/save-live-status.js');

function setup() {
    document.body.innerHTML = '<div class="plexiscribe-statusbar" id="plexiscribe-modal-status"></div>';
    const state = {
        wordCount: 1,
        charCount: 1,
        currentPage: 1,
        pageCount: 1,
        zoom: 100,
        language: 'en-US',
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
    return { state, ui, status: document.getElementById('plexiscribe-modal-status') };
}

const region = () => document.getElementById(SAVE_LIVE_REGION_ID);

test('save state is mirrored into a persistent polite live region', () => {
    const { ui, status } = setup();
    ui.updateStatusBar();
    const live = region();
    assert.ok(live, 'live region exists');
    assert.equal(live.getAttribute('role'), 'status');
    assert.equal(live.getAttribute('aria-live'), 'polite');
    assert.equal(live.getAttribute('aria-atomic'), 'true');
    assert.equal(live.classList.contains('pcx-sr-only'), true, 'visually hidden, no restyle');
    assert.equal(live.textContent, 'Saved');

    // The visible status bar is still owned by updateStatusBar(); the mirror
    // never hijacks or restyles it.
    const visible = status.querySelector('[data-status="save"]');
    assert.ok(visible, 'visible save-status span still renders');
    assert.equal(visible.textContent.indexOf('Saved') !== -1, true);
});

test('region survives status-bar re-renders and tracks save transitions', () => {
    const { state, ui } = setup();
    ui.updateStatusBar();
    const firstRegion = region();

    state.saving = true;
    ui.updateStatusBar();
    assert.equal(region() === firstRegion, true, 'same live region node is reused across re-renders');
    assert.equal(region().textContent, 'Saving…');

    state.saving = false;
    state.saveFailed = true;
    ui.updateStatusBar();
    assert.equal(region().textContent, 'Save failed');

    state.saveFailed = false;
    state.dirty = true;
    ui.updateStatusBar();
    assert.equal(region().textContent, 'Unsaved changes');

    // Identical copy does not re-announce; a single persistent region exists.
    ui.updateStatusBar();
    assert.equal(region().textContent, 'Unsaved changes');
    assert.equal(document.querySelectorAll(`#${SAVE_LIVE_REGION_ID}`).length, 1,
        'a single persistent region is reused');
});

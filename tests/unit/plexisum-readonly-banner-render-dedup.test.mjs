// Perf regression: updatePermissionUi() rewrote the PlexiSum read-only banner
// strip (style.display + textContent) on every loadViewport() pass. Presence,
// sync and remote-delta frames re-run loadViewport() with an unchanged
// permission model, so those frames churned the same two writes for nothing.
// The banner is a pure function of state.canEdit; an identical repaint must
// write nothing. Counts scalar writes only, never deep-diffs happy-dom nodes
// (512 MB OOM here).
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

const { createWorkspaceSurface } = await import('../../src/js/suite/apps/plexisum/workspace/surface.js');

function harness() {
    const container = document.createElement('div');
    const state = {
        title: 'Test', pinned: false, isTemplate: false,
        canEdit: true, busy: false, cells: new Map(),
        selectedRow: 0, selectedColumn: 0,
    };
    const surface = createWorkspaceSurface(container, { onBack() {}, state, api: {} });
    const banner = surface.readOnlyBanner;
    assert.ok(banner, 'read-only banner mounted');

    let writes = 0;
    const style = banner.style;
    let displayDesc = null;
    for (let p = style; p && !displayDesc; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, 'display');
        if (d && typeof d.set === 'function') displayDesc = d;
    }
    assert.ok(displayDesc, 'style.display accessor found');
    Object.defineProperty(style, 'display', {
        configurable: true,
        get() { return displayDesc.get.call(this); },
        set(v) { writes += 1; return displayDesc.set.call(this, v); },
    });
    let textDesc = null;
    for (let p = banner; p && !textDesc; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, 'textContent');
        if (d && typeof d.set === 'function') textDesc = d;
    }
    assert.ok(textDesc, 'textContent accessor found');
    Object.defineProperty(banner, 'textContent', {
        configurable: true,
        get() { return textDesc.get.call(this); },
        set(v) { writes += 1; return textDesc.set.call(this, v); },
    });
    return {
        state, surface, banner,
        get writes() { return writes; },
        clearText() { textDesc.set.call(banner, ''); }, // external clear, uncounted
    };
}

test('an unchanged permission model does not rewrite the read-only banner', () => {
    const h = harness();
    h.state.canEdit = false;
    h.surface.updatePermissionUi();
    assert.equal(h.writes, 2, 'first paint writes display and text once');
    assert.equal(h.banner.style.display, 'block');
    assert.match(h.banner.textContent, /view-only/);

    // Presence/sync/remote frames re-run loadViewport with the same model.
    for (let i = 0; i < 12; i += 1) h.surface.updatePermissionUi();
    assert.equal(h.writes, 2, 'identical repaints write nothing');
    assert.equal(h.banner.style.display, 'block');
    assert.match(h.banner.textContent, /view-only/);
});

test('a permission change repaints exactly once in both directions', () => {
    const h = harness();
    h.state.canEdit = false;
    h.surface.updatePermissionUi();
    assert.equal(h.writes, 2, 'first paint');
    h.state.canEdit = true;
    h.surface.updatePermissionUi();
    assert.equal(h.writes, 4, 'edit access repaints once');
    assert.equal(h.banner.style.display, 'none');
    assert.equal(h.banner.textContent, '');
    h.surface.updatePermissionUi();
    assert.equal(h.writes, 4, 'unchanged again is skipped');
});

test('an externally cleared banner forces a full repaint', () => {
    const h = harness();
    h.state.canEdit = false;
    h.surface.updatePermissionUi();
    assert.equal(h.writes, 2, 'first paint');
    h.clearText();
    h.surface.updatePermissionUi();
    assert.equal(h.writes, 4, 'cleared text cannot reuse the memoized key');
    assert.match(h.banner.textContent, /view-only/);
});

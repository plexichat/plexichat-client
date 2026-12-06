// Perf regression: updateDebugOverlay() re-runs on every debugger step, resume,
// pause and breakpoint change, and renderDebugVars() cleared and rebuilt one DOM
// row per local on every pass even when the observed locals were unchanged. The
// locals strip is a pure function of the vars map (and the paused empty-state
// label), so a duplicate overlay sync must mount nothing. This test counts host
// appends as a scalar only; it never deep-diffs DOM objects (happy-dom 512 MB
// OOM in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};

const { createDebugPanel } = await import('../../src/js/plexiscript/debug-panel.js');

function harness(vars = { x: 1, y: 2 }) {
    document.body.innerHTML = '';
    const state = {
        breakpoints: [],
        debugState: { paused: true, line: 7, stack: [], vars: { ...vars } },
        debugRunning: true,
        debugSAB: null,
        watchExpressions: [],
    };
    const panel = document.createElement('div');
    panel.id = 'plexiscript-debug-overlay';
    panel.innerHTML = '<div class="plexiscript-debug-header"><strong></strong></div>'
        + '<button class="plexiscript-debug-resume"></button>'
        + '<button class="plexiscript-debug-step"></button>'
        + '<div class="plexiscript-debug-bps"></div>'
        + '<div class="plexiscript-debug-stack"></div>'
        + '<div class="plexiscript-debug-vars"></div>'
        + '<div class="plexiscript-debug-watch"></div>'
        + '<pre class="plexiscript-debug-code"></pre>';
    document.body.appendChild(panel);
    const api = createDebugPanel({
        MODAL_ID: 'plexiscript', state, $: (id) => document.getElementById(id),
        appendTerminalLine() {}, clearTerminal() {},
    });
    const box = panel.querySelector('.plexiscript-debug-vars');
    let appends = 0;
    const realAppend = box.appendChild.bind(box);
    box.appendChild = (node) => { appends += 1; return realAppend(node); };
    api.updateDebugOverlay();
    const baseline = appends;
    appends = 0;
    return { state, api, panel, box, baseline, get appends() { return appends; } };
}

test('unchanged locals do not rebuild the vars strip', () => {
    const h = harness();
    assert.equal(h.baseline, 2, 'first overlay sync mounts one row per local');
    h.api.updateDebugOverlay();
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 0, 'identical locals must not append any var row');
    assert.equal(h.box.querySelectorAll('.plexiscript-debug-var').length, 2,
        'mounted local count is unchanged');
});

test('a breakpoint-only change does not rebuild the vars strip', () => {
    const h = harness();
    h.state.breakpoints.push(7);
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 0, 'a breakpoint change alone must not rebuild the locals');
});

test('a real locals change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.debugState.vars.z = 9;
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 3, 'one row appended per local after a real change');
    assert.equal(h.box.querySelectorAll('.plexiscript-debug-var').length, 3,
        'the longer strip is painted');
});

test('a paused-state-only change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.debugState.paused = false;
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 2, 'the paused empty-state label is part of the key');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    h.box.innerHTML = '';
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 2, 'a cleared strip cannot reuse the memoized key');
});

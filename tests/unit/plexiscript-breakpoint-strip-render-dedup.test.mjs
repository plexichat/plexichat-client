// Perf regression: updateDebugOverlay() re-runs on every debugger step, resume
// and pause even when the breakpoint set is unchanged, and renderDebugBreakpoints()
// cleared and rebuilt one DOM node per breakpoint on every pass. The strip is a
// pure function of the sorted breakpoints, so a duplicate overlay sync must mount
// nothing. This test counts host appends as a scalar only; it never deep-diffs
// DOM objects (happy-dom deep-diff OOMs in this repo).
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

function harness() {
    // updateDebugOverlay() looks the overlay up by a fixed id; drop any panel
    // left by a previous case so each case syncs its own strip.
    document.body.innerHTML = '';
    const state = {
        breakpoints: [3, 7, 11],
        debugState: { paused: false, line: 0, stack: [], vars: {} },
        debugRunning: false,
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
    const box = panel.querySelector('.plexiscript-debug-bps');
    let appends = 0;
    const realAppend = box.appendChild.bind(box);
    box.appendChild = (node) => { appends += 1; return realAppend(node); };
    api.updateDebugOverlay();
    const baseline = appends;
    appends = 0;
    return { state, api, panel, box, baseline, get appends() { return appends; } };
}

test('an unchanged breakpoint set does not rebuild the breakpoint strip', () => {
    const h = harness();
    assert.equal(h.baseline, 3, 'first overlay sync mounts one row per breakpoint');
    // Step / resume / pause style syncs leave the breakpoint model untouched.
    h.api.updateDebugOverlay();
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 0, 'identical breakpoints must not append any row');
    assert.equal(h.box.querySelectorAll('.plexiscript-debug-bp').length, 3,
        'mounted breakpoint count is unchanged');
});

test('a real breakpoint change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.breakpoints = [5, 9];
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 2, 'one row appended per remaining breakpoint');
    assert.equal(h.box.querySelectorAll('.plexiscript-debug-bp').length, 2,
        'the shorter strip is painted');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    h.box.innerHTML = '';
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 3, 'a cleared strip cannot reuse the memoized key');
});

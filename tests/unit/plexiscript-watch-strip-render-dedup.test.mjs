// Perf regression: updateDebugOverlay() re-runs on every debugger step, resume,
// pause and breakpoint change, and renderDebugWatch() cleared and rebuilt one
// DOM row per watch expression on every pass. The strip is a pure function of
// the expressions and their displayed values, so a duplicate overlay sync must
// mount nothing. This test counts host appends as a scalar only; it never
// deep-diffs DOM objects (happy-dom deep-diff OOMs in this repo).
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

function harness(watches = ['a', 'b']) {
    // updateDebugOverlay() looks the overlay up by a fixed id; drop any panel
    // left by a previous case so each case syncs its own strip.
    document.body.innerHTML = '';
    const state = {
        breakpoints: [],
        debugState: { paused: false, line: 0, stack: [], vars: { a: 1, b: 2 } },
        debugRunning: false,
        debugSAB: null,
        watchExpressions: watches.slice(),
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
    const box = panel.querySelector('.plexiscript-debug-watch');
    let appends = 0;
    const realAppend = box.appendChild.bind(box);
    box.appendChild = (node) => { appends += 1; return realAppend(node); };
    api.updateDebugOverlay();
    const baseline = appends;
    appends = 0;
    return { state, api, panel, box, baseline, get appends() { return appends; } };
}

test('an unchanged watch list does not rebuild the watch strip', () => {
    const h = harness();
    assert.equal(h.baseline, 2, 'first overlay sync mounts one row per watch');
    // Step / resume / pause style syncs leave the watch model untouched.
    h.api.updateDebugOverlay();
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 0, 'identical watches must not append any row');
    assert.equal(h.box.querySelectorAll('.plexiscript-debug-watch-row').length, 2,
        'mounted watch count is unchanged');
});

test('a breakpoint-only change does not rebuild the watch strip', () => {
    const h = harness();
    h.state.breakpoints.push(7);
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 0, 'a breakpoint change alone must not rebuild watches');
});

test('a real watch change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.watchExpressions.push('c');
    h.state.debugState.vars.c = 3;
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 3, 'one row appended per watch after a real change');
    assert.equal(h.box.querySelectorAll('.plexiscript-debug-watch-row').length, 3,
        'the longer strip is painted');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    h.box.innerHTML = '';
    h.api.updateDebugOverlay();
    assert.equal(h.appends, 2, 'a cleared strip cannot reuse the memoized key');
});

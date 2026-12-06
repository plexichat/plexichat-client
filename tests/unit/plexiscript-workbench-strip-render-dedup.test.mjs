// Perf regression: createDebugWorkbench().render() re-runs on every debugger
// step/resume and on watch edits. renderWatch() and renderStack() cleared and
// rebuilt one DOM row per entry on every pass even when the expressions, their
// displayed values and the stack frames were unchanged. Both strips are pure
// functions of their visible model, so a duplicate sync must mount nothing.
// This test counts host appends as scalars only; it never deep-diffs DOM
// objects (happy-dom 512 MB OOM in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};

const { createDebugWorkbench } = await import('../../src/js/plexiscript/debug-workbench.js');
const { STEP_MODE } = await import('../../src/js/plexiscript/callstack.js');

function harness() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.id = 'plexiscript-container';
    document.body.appendChild(container);
    const state = {
        breakpoints: [],
        watchExpressions: ['x', 'y'],
        debugState: {
            paused: true, line: 3, depth: 1,
            stack: [{ name: 'outer', line: 1 }, { name: 'inner', line: 3 }],
            vars: { x: 1, y: 2 },
        },
    };
    const api = createDebugWorkbench({
        MODAL_ID: 'plexiscript', state,
        $: (id) => (id === 'plexiscript-container' ? container : null),
        updateDebugOverlay() {},
        appendTerminalLine() {},
    });
    api.open();
    const panel = document.getElementById('plexiscript-debug-workbench');
    const watch = panel.querySelector('.ps-wb-watch-list');
    const stack = panel.querySelector('.ps-wb-stack-list');
    let watchAppends = 0;
    let stackAppends = 0;
    const realWatchAppend = watch.appendChild.bind(watch);
    const realStackAppend = stack.appendChild.bind(stack);
    watch.appendChild = (node) => { watchAppends += 1; return realWatchAppend(node); };
    stack.appendChild = (node) => { stackAppends += 1; return realStackAppend(node); };
    const baseline = { watch: watchAppends, stack: stackAppends };
    watchAppends = 0;
    stackAppends = 0;
    return {
        state, api, panel, watch, stack, baseline,
        get watchAppends() { return watchAppends; },
        get stackAppends() { return stackAppends; },
    };
}

test('unchanged model does not rebuild either strip', () => {
    const h = harness();
    // The spy attaches after open()'s first render, so only later appends count.
    assert.equal(h.baseline.watch, 0, 'spy attaches after the initial mount');
    assert.equal(h.baseline.stack, 0, 'spy attaches after the initial mount');
    assert.equal(h.watch.querySelectorAll('.ps-wb-watch-row').length, 2, 'first render mounts one row per watch');
    assert.equal(h.stack.querySelectorAll('.ps-wb-frame').length, 2, 'first render mounts one button per frame');
    h.api.render();
    h.api.render();
    assert.equal(h.watchAppends, 0, 'identical watches must not append any row');
    assert.equal(h.stackAppends, 0, 'identical frames must not append any button');
    assert.equal(h.watch.querySelectorAll('.ps-wb-watch-row').length, 2, 'watch row count unchanged');
    assert.equal(h.stack.querySelectorAll('.ps-wb-frame').length, 2, 'frame button count unchanged');
});

test('a step with unchanged values and frames does not rebuild either strip', () => {
    const h = harness();
    assert.equal(h.api.step(STEP_MODE.OVER), true, 'a paused workbench can step');
    assert.equal(h.state.debugState.paused, false, 'step clears the paused flag');
    assert.equal(h.watchAppends, 0, 'stepping must not rebuild the watch strip');
    assert.equal(h.stackAppends, 0, 'stepping must not rebuild the stack strip');
});

test('a real watch value change rebuilds only the watch strip', () => {
    const h = harness();
    h.state.debugState.vars.x = 99;
    h.api.render();
    assert.equal(h.watchAppends, 2, 'one watch row appended per expression after a value change');
    assert.equal(h.stackAppends, 0, 'unchanged stack is not rebuilt');
});

test('a real stack change rebuilds only the stack strip', () => {
    const h = harness();
    h.state.debugState.stack.push({ name: 'top', line: 9 });
    h.api.render();
    assert.equal(h.stackAppends, 3, 'one button appended per frame after a real stack change');
    assert.equal(h.watchAppends, 0, 'unchanged watches are not rebuilt');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    h.watch.innerHTML = '';
    h.stack.innerHTML = '';
    h.api.render();
    assert.equal(h.watchAppends, 2, 'a cleared watch strip cannot reuse the memoized key');
    assert.equal(h.stackAppends, 2, 'a cleared stack strip cannot reuse the memoized key');
});

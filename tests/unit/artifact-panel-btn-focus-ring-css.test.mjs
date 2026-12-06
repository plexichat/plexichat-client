/**
 * UI-178: the Artifact panel header icon buttons are native `<button>`s with a
 * `cursor: pointer` base and a `:hover` background/ink cue, but the stylesheet
 * injected by src/js/artifact-panel.js had no `:focus-visible` rule at all.
 * Restore the token-backed, layout-neutral ring used by the other button-like
 * controls; the global forced-colors CanvasText outline still wins once
 * box-shadows are stripped.
 *
 * Text/scalar assertions only - no happy-dom, no DOM-node deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const js = read('../../src/js/artifact-panel.js');
const reset = read('../../src/css/base/reset.css');
const vars = read('../../src/css/base/variables.css');

/** Declaration string of an exact injected-CSS selector. */
function blockFor(selector) {
    const marker = `"${selector}{" +`;
    const start = js.indexOf(marker);
    assert.notEqual(start, -1, `missing injected CSS rule: ${selector}`);
    const end = js.indexOf('"}" +', start + marker.length);
    assert.notEqual(end, -1, `unbalanced injected CSS block for: ${selector}`);
    return js.slice(start, end);
}

test('artifact panel icon buttons have a pointer affordance', () => {
    const base = blockFor('.artifact-panel-btn');
    assert.equal(/cursor:\s*pointer\s*;/.test(base), true);
    const hover = blockFor('.artifact-panel-btn:hover');
    assert.equal(/background\s*:/.test(hover), true);
    assert.equal(/color\s*:/.test(hover), true);
});

test('the icon buttons are native buttons in the live markup', () => {
    assert.equal(js.includes('<button class="artifact-panel-btn"'), true);
});

test('icon buttons restore the token-backed, layout-neutral focus ring', () => {
    const focus = blockFor('.artifact-panel-btn:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true,
        'component rule overrides the normal-theme global outline');
    assert.equal(/box-shadow:\s*var\(--focus-ring\)\s*;/.test(focus), true,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(
        /\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus),
        false,
        'focus rule changes no geometry',
    );
});

test('focus rule keeps no author outline that could fight forced-colors', () => {
    const focus = blockFor('.artifact-panel-btn:focus-visible');
    assert.equal(/outline(?!-offset)\s*:\s*(?!none\b)/.test(focus), false,
        'no new outline colour - the global !important CanvasText outline wins');
});

test('--focus-ring token and global forced-colors fallback are intact', () => {
    assert.match(
        vars,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)/,
    );
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(
        reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
    );
});

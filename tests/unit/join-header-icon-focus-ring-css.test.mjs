/**
 * UI-170: keyboard focus ring for the active-Joins header chip.
 *
 * `showJoinHeaderIcon()` in src/js/join.js promotes `.Join-header-icon` to a
 * role="button", tabindex="0" custom control and routes Enter / Space through
 * the same `showJoinPanel()` path a pointer click uses. Its pointer affordance
 * is `cursor: pointer` plus the `:hover` background / border / pulse cue in
 * join.css. The committed join.css had no component-level `:focus-visible`
 * rule for the chip, so the shared token-backed, layout-neutral ring used by
 * the other button-like controls was absent. The fix restores it with
 * `box-shadow: var(--focus-ring)` plus `outline: none` at component
 * specificity; `animation: none` stops the hover pulse (itself a box-shadow
 * animation) from masking the ring when hover and focus coincide. The global
 * forced-colors `:focus-visible` rule (!important, CanvasText) still wins once
 * author box-shadows are stripped.
 *
 * Stylesheets and scripts are read from committed HEAD blobs (cat-file) as
 * text only - scalar/string assertions, no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);

const css = committed('src/css/join.css');
const js = committed('src/js/join.js');
const reset = committed('src/css/base/reset.css');
const vars = committed('src/css/base/variables.css');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = selector + ' {';
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block for ' + selector);
}

test('the Join header chip is a focusable role=button custom control', () => {
    assert.equal(js.includes('icon.setAttribute("role", "button")'), true,
        'the chip exposes role=button');
    assert.equal(js.includes('icon.setAttribute("tabindex", "0")'), true,
        'the chip is a document Tab stop');
    assert.match(js, /event\.key !== "Enter" && event\.key !== " "/,
        'Enter and Space activate the same panel path as a pointer click');
});

test('the chip keeps its pointer affordance and hover cues', () => {
    assert.match(ruleFor(css, '.Join-header-icon'), /cursor:\s*pointer\s*;/);
    const hover = ruleFor(css, '.Join-header-icon:hover');
    assert.match(hover, /background\s*:/, 'hover background cue unchanged');
    assert.match(hover, /border-color\s*:/, 'hover border cue unchanged');
    assert.match(hover, /animation:\s*pulse 1s ease infinite\s*;/, 'hover pulse unchanged');
});

test('the chip gains a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.Join-header-icon:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.match(focus, /animation:\s*none\s*;/,
        'the hover box-shadow pulse cannot mask the focus ring');
    assert.equal(/outline(?!-offset)\s*:(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('the --focus-ring token is the documented double box-shadow ring', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});

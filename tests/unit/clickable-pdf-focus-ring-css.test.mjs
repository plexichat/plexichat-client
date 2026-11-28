/**
 * UI-163: keyboard focus ring for the clickable PDF preview glyph.
 *
 * In src/js/modules/messages/message-renderer.js the PDF attachment glyph is
 * emitted as `<div class="pdf-icon clickable-pdf" role="button" tabindex="0">`
 * and src/js/messages.js wires Enter/Space to the same openPreview path as a
 * pointer click. Its pointer affordance is `cursor: pointer` plus the
 * `:hover` colour/background wash, but the committed
 * src/css/features/messages.css had no component-level `:focus-visible` rule
 * for it, so the token-backed layered ring used by the other button-like
 * controls was absent. The fix adds `box-shadow: var(--focus-ring)` (layout
 * neutral) plus `outline: none` at component specificity; the global
 * forced-colors `:focus-visible` rule (!important, CanvasText) still wins
 * once box-shadows are stripped.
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
const committed = (rel) => git('cat-file', 'blob', `${HEAD}:${rel}`);

const css = committed('src/css/features/messages.css');
const renderer = committed('src/js/modules/messages/message-renderer.js');
const messagesJs = committed('src/js/messages.js');
const reset = committed('src/css/base/reset.css');
const vars = committed('src/css/base/variables.css');
const entry = committed('src/css/entry-main.css');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('PDF preview glyph is a focusable button with one shared activation path', () => {
    assert.match(renderer, /class="pdf-icon clickable-pdf" role="button" tabindex="0"/,
        'the glyph is a role=button / tabindex=0 control');
    assert.match(messagesJs, /querySelectorAll\("\.clickable-pdf"\)/, 'click handler is bound');
    assert.match(messagesJs, /addEventListener\("keydown"/, 'keydown is bound');
    assert.match(messagesJs, /e\.key !== "Enter" && e\.key !== " "/, 'Enter and Space accepted');
});

test('PDF preview glyph keeps its pointer affordance (cursor + hover cue)', () => {
    assert.match(ruleFor(css, '.attachment-pdf .clickable-pdf'), /cursor:\s*pointer\s*;/);
    const hover = ruleFor(css, '.attachment-pdf .clickable-pdf:hover');
    assert.match(hover, /color:\s*var\(--text-primary\)\s*;/);
    assert.match(hover, /background:\s*var\(--bg-hover\)\s*;/);
});

test('PDF preview glyph gains a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.attachment-pdf .clickable-pdf:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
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

test('messages.css loads after reset.css so the scoped rule can override', () => {
    assert.equal(entry.indexOf('./features/messages.css') > entry.indexOf('./base/reset.css'), true);
});

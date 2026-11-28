/**
 * UI-176: forced-colors-safe keyboard focus for context-menu items.
 *
 * `.context-menu-item:focus-visible` sets `outline: none` and draws its
 * keyboard ring with `box-shadow: var(--focus-ring)`. forced-colors strips
 * author box-shadows, so this item had no explicit component-level fallback
 * (unlike the hidden-input siblings in base/reset.css and the PlexiScribe
 * table-menu buttons). The normal-theme token ring is preserved; the new
 * forced-colors block outlines the focused item with a system colour.
 *
 * Stylesheets are read from committed HEAD blobs (cat-file) as text only:
 * scalar/string assertions, no happy-dom and no DOM deep-diff.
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
const css = committed('src/css/components/context-menu.css');
const reset = committed('src/css/base/reset.css');

/** Declaration body of the first `selector { ... }` rule (brace-balanced). */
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

/** Declaration body of `@media (forced-colors: active)` (brace-balanced). */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block');
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

test('normal theme keeps the token-backed focus ring', () => {
    const focus = ruleFor(css, '.context-menu-item:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component still suppresses the normal-theme global outline');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus keeps the documented --focus-ring token');
    assert.equal(/outline:\s*2px/.test(focus), false,
        'no hard-coded outline colour in the normal focus rule');
});

test('forced-colors outlines the focused menu item with a system colour', () => {
    const block = forcedColorsBlock(css);
    assert.match(block, /\.context-menu-item:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+CanvasText\s*;/,
        'focused item needs a real CanvasText outline once shadows are stripped');
    assert.match(block, /\.context-menu-item:focus-visible\s*\{[^}]*outline-offset:\s*2px\s*;/,
        'the system-colour ring needs an offset to stay visible');
    assert.match(block, /\.context-menu-separator\s*\{[^}]*background:\s*CanvasText\s*;/,
        'the existing separator fallback is preserved');
    assert.equal(block.includes('var(--'), false,
        'author tokens collapse in forced-colors and must not be relied on');
});

test('the fallback is scoped to forced-colors and comes after the base rule', () => {
    assert.equal(
        css.indexOf('@media (forced-colors: active)') >
            css.indexOf('.context-menu-item:focus-visible {'),
        true,
        'forced-colors block must come after the normal focus rule',
    );
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+CanvasText\s+!important\s*;/,
        'the global forced-colors outline remains authoritative');
});

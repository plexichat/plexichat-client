/**
 * UI-217: forced-colors-safe Alpha badge label (gradient-clipped text).
 *
 * `.profile-badge[title*="Alpha"] .badge-name` paints its label as a gradient
 * clipped to the glyphs (`-webkit-background-clip: text` plus a transparent
 * `-webkit-text-fill-color`). In `forced-colors: active` the user agent drops
 * background images, so the gradient disappears while the text fill stays
 * transparent: Canvas-on-Canvas, and the badge label is invisible. A sibling
 * themed element in this file (the presence dot) already carries a
 * forced-colors fallback; this label did not. The new scoped fallback restores
 * solid system text ink and leaves the normal-theme gradient untouched.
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
const css = committed('src/css/features/profile.css');

const BADGE = '.profile-badge[title*="Alpha"] .badge-name';
const MARKER = '@media (forced-colors: active)';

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

/** Every `@media (forced-colors: active)` block, with its start offset/body. */
function forcedColorsBlocks(source) {
    const blocks = [];
    let from = 0;
    while (true) {
        const start = source.indexOf(MARKER, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'forced-colors block has no opening brace');
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors media block');
        blocks.push({ start, body: source.slice(open + 1, end) });
        from = end + 1;
    }
    return blocks;
}

/** The forced-colors block covering `selector`, or null. */
function forcedColorsBlockFor(source, selector) {
    return forcedColorsBlocks(source).find((b) => b.body.includes(selector)) ?? null;
}

test('normal theme keeps the gradient-clipped badge label', () => {
    const rule = ruleFor(css, BADGE);
    assert.match(rule, /background:\s*linear-gradient\(/,
        'normal badge label still uses its gradient fill');
    assert.match(rule, /-webkit-background-clip:\s*text\s*;/,
        'normal label still clips the gradient to the glyphs');
    assert.match(rule, /-webkit-text-fill-color:\s*transparent\s*;/,
        'normal label still paints the gradient through the glyphs');
    assert.match(rule, /background-clip:\s*text\s*;/,
        'standard background-clip is preserved for normal themes');
});

test('forced-colors restores solid system ink for the badge label', () => {
    const fc = forcedColorsBlockFor(css, BADGE);
    assert.ok(fc, 'expected a forced-colors block covering ' + BADGE);
    const rule = ruleFor(fc.body, BADGE);
    assert.match(rule, /background:\s*none\s*;/,
        'the gradient background must be dropped so it cannot vanish in forced-colors');
    assert.match(rule, /-webkit-text-fill-color:\s*CanvasText\s*;/,
        'transparent text fill must become solid system ink');
    assert.match(rule, /(?:^|\s)color:\s*CanvasText\s*;/,
        'text colour must resolve to a system colour');
    assert.equal(/background-clip:\s*text/.test(rule), false,
        'clipped-to-text gradient must be disabled in forced-colors');
    assert.equal(fc.body.includes('var(--'), false,
        'author tokens collapse in forced-colors and must not be relied on');
});

test('the sibling themed element keeps its own forced-colors fallback', () => {
    assert.ok(forcedColorsBlocks(css).length >= 2,
        'the pre-existing forced-colors fallback in profile.css must be preserved');
});

test('the fallback is scoped to forced-colors and comes after the base rule', () => {
    const fc = forcedColorsBlockFor(css, BADGE);
    assert.ok(fc, 'expected a forced-colors block covering ' + BADGE);
    assert.equal(fc.start > css.indexOf(BADGE + ' {'), true,
        'forced-colors block must come after the normal gradient rule');
});

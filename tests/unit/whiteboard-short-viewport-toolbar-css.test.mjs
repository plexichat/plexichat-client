/**
 * Short-viewport guard for the PlexiBoard (whiteboard) toolbar chrome.
 *
 * `.whiteboard-toolbar` intentionally wraps on narrow widths (WCAG 1.4.10
 * reflow guard in whiteboard-toolbar-reflow-css.test.mjs). In the floating
 * artifact panel that wrap is unbounded vertically: the toolbars are
 * `flex-shrink: 0` chrome inside a 88vh (92vh below 768px) panel with a 200px
 * floor, while the stage is `flex: 1; min-height: 0`. On a landscape phone
 * (or the 320x180 CSS viewport of a 640x360 window at 200% zoom) the two
 * wrapped toolbars need more than the whole panel, so the stage collapses to
 * zero and the trailing toolbar rows are clipped by the panel's
 * `overflow: hidden` with no scrollport anywhere - the canvas is unreachable
 * and most tools cannot be clicked.
 *
 * The fix keeps each toolbar on one horizontally scrollable row while the
 * viewport is short, so every segment stays reachable and the stage keeps the
 * remaining height. These tests read the stylesheets directly: scalar
 * string assertions only, no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const WHITEBOARD = read('../../src/css/features/whiteboard.css');
const ENTRY = read('../../src/css/entry-main.css');

const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    assert.fail('unbalanced CSS block');
}

/** Declaration bodies of every `@media (<query>)` block, in source order. */
function mediaBlocks(css, query) {
    const plain = withoutComments(css);
    const marker = `@media (${query})`;
    const blocks = [];
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        if (at === -1) break;
        const open = plain.indexOf('{', at + marker.length);
        assert.notEqual(open, -1, `unbalanced media query: ${query}`);
        const close = blockEnd(plain, open);
        blocks.push(plain.slice(open + 1, close));
        from = close + 1;
    }
    return blocks;
}

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(css, selector) {
    const plain = withoutComments(css);
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    return plain.slice(open + 1, blockEnd(plain, open));
}

test('short viewports get a whiteboard-toolbar cap', () => {
    const blocks = mediaBlocks(RESPONSIVE, 'height <= 480px');
    assert.ok(blocks.length > 0, 'missing @media (height <= 480px) in responsive.css');
    const cap = blocks.find((block) => /\.whiteboard-toolbar\s*\{/.test(block));
    assert.ok(cap, 'the short-viewport block must target .whiteboard-toolbar');

    const rule = blockFor(cap, '.whiteboard-toolbar');
    assert.match(rule, /flex-wrap:\s*nowrap\s*;/, 'wrapped rows must collapse to one row');
    assert.match(rule, /overflow-x:\s*auto\s*;/, 'overflowing segments must stay reachable');
    assert.match(rule, /overflow-y:\s*hidden\s*;/, 'the row itself must not grow a second scrollport');
});

test('the cap is scoped to short viewports, not the base cascade', () => {
    // Drop every @media block, then look for a bare .whiteboard-toolbar rule.
    let plain = withoutComments(RESPONSIVE);
    for (;;) {
        const at = plain.indexOf('@media');
        if (at === -1) break;
        const open = plain.indexOf('{', at);
        const close = blockEnd(plain, open);
        plain = plain.slice(0, at) + plain.slice(close + 1);
    }
    assert.doesNotMatch(plain, /\.whiteboard-toolbar\s*\{/,
        'responsive.css must not restyle .whiteboard-toolbar outside the media query');

    const tall = mediaBlocks(RESPONSIVE, 'height <= 700px')
        .concat(mediaBlocks(RESPONSIVE, 'width <= 768px'));
    for (const block of tall) {
        assert.doesNotMatch(block, /\.whiteboard-toolbar\s*\{[^}]*flex-wrap:\s*nowrap/,
            'taller/other viewport blocks must not pin the toolbar to one row');
    }
});

test('the narrow-width reflow guard stays in place on tall screens', () => {
    const bar = blockFor(WHITEBOARD, '.whiteboard-toolbar');
    assert.match(bar, /flex-wrap:\s*wrap\s*;/, 'whiteboard.css keeps its wrap guard');
});

test('responsive.css loads after whiteboard.css so the cap wins the cascade', () => {
    const whiteboard = ENTRY.indexOf("@import './features/whiteboard.css';");
    const responsive = ENTRY.indexOf("@import './utilities/responsive.css';");
    assert.notEqual(whiteboard, -1, 'entry-main.css must import whiteboard.css');
    assert.notEqual(responsive, -1, 'entry-main.css must import responsive.css');
    assert.ok(whiteboard < responsive,
        'responsive.css must come after whiteboard.css for the equal-specificity override');
});

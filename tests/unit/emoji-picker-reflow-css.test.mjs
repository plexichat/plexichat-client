/**
 * WCAG 1.4.10 reflow guard for the emoji / sticker picker panels.
 *
 * `.emoji-picker` is a fixed 320px popover. Its `#emoji-grid` / `.emoji-grid`
 * panel is a `contain: layout paint` island (`overflow-y: auto`) that lays its
 * `.emoji-category` children out in a fixed `repeat(8, 1fr)` grid, while each
 * `.emoji-category-grid` is itself a fixed `repeat(8, 1fr)` of 36px-wide
 * `.emoji-item` tiles (2px gaps, 2px side padding). The sticker picker reuses
 * the same panel and forces a fixed `repeat(3, 1fr)` `.sticker-grid-layout`
 * with `!important`.
 *
 * At the 320px CSS width produced by 400% zoom the picker's content box is
 * ~298px, but eight 36px tiles plus seven 2px gaps need 302px, and the nested
 * 8-column grid gives each outer track a 302px min-content contribution so the
 * outer grid needs thousands of pixels. Paint containment clips everything
 * past the panel edge, so whole categories and the last emoji in each row
 * vanish. emoji-picker.css has no `@media (width <= 768px)` override.
 *
 * The fix stacks both grids into one column below the mobile breakpoint. Every
 * rule is media-query scoped, so the desktop grids are unchanged.
 *
 * Read the stylesheets directly — string/scalar/boolean assertions only, no
 * DOM and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const responsive = load('utilities/responsive.css');
const picker = load('components/emoji-picker.css');
const variables = load('base/variables.css');

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

/** Whole at-rule (including its prelude) matched by its opening text. */
function atRule(source, marker) {
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing at-rule: ${marker}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        if (source[i] === '}') {
            depth--;
            if (depth === 0) return { text: source.slice(start, i + 1), body: source.slice(open + 1, i) };
        }
    }
    assert.fail(`unbalanced at-rule: ${marker}`);
}

function tokenPx(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token --${name}`);
    let value = match[1].trim();
    if (value.startsWith('var(')) {
        const inner = value.match(/var\(\s*(--[\w-]+)\s*\)/)[1].slice(2);
        return tokenPx(inner);
    }
    const px = Number.parseFloat(value);
    assert.ok(Number.isFinite(px), `token --${name} is not a length: ${value}`);
    return px;
}

const narrow = atRule(responsive, '@media (width <= 768px)');

test('desktop picker keeps fixed multi-column grids inside paint containment', () => {
    assert.match(blockFor(picker, '.emoji-picker'), /width:\s*320px/);
    assert.match(blockFor(picker, '#emoji-grid'), /contain:\s*layout paint/);
    assert.match(blockFor(picker, '.emoji-grid'), /contain:\s*layout paint/);
    assert.match(blockFor(picker, '.emoji-grid'), /grid-template-columns:\s*repeat\(8,\s*1fr\)/);
    assert.match(blockFor(picker, '.emoji-category-grid'), /grid-template-columns:\s*repeat\(8,\s*1fr\)/);
    assert.match(blockFor(picker, '.emoji-item'), /width:\s*36px/);
    assert.match(blockFor(picker, '.emoji-category-grid'), /gap:\s*2px/);
    assert.match(blockFor(picker, '.sticker-grid-layout'), /grid-template-columns:\s*repeat\(3,\s*1fr\)/);
    assert.equal(tokenPx('space-sm'), 8);
    // The picker stylesheet itself carries no narrow-width escape hatch.
    assert.doesNotMatch(picker, /@media[^{}]*width[^{}]*768/);
});

test('the 320px content box cannot fit eight 36px emoji tracks', () => {
    const viewport = 320;
    const pickerContent = viewport - 2; // 1px border each side
    const gridContent = pickerContent - 2 * tokenPx('space-sm'); // 318 - 16 = 302
    const categoryContent = gridContent - 4; // .emoji-category-grid padding: 0 2px
    const emojiTrackMin = 8 * 36 + 7 * 2; // eight 36px items + seven 2px gaps = 302
    assert.equal(pickerContent, 318);
    assert.equal(gridContent, 302);
    assert.equal(categoryContent, 298);
    assert.equal(emojiTrackMin, 302);
    assert.ok(emojiTrackMin > categoryContent,
        'eight fixed emoji tracks overflow the panel paint-containment edge');
});

test('narrow rule stacks the picker grids into one column', () => {
    assert.match(blockFor(narrow.body, '.emoji-grid'), /grid-template-columns:\s*1fr\s*;/);
    assert.match(blockFor(narrow.body, '.emoji-category-grid'), /grid-template-columns:\s*1fr\s*;/);
    assert.match(blockFor(narrow.body, '.sticker-grid-layout'),
        /grid-template-columns:\s*1fr\s*!important/);
});

test('the stacking rules are media-scoped, so the desktop grids are untouched', () => {
    const outside = responsive.replace(narrow.text, '');
    assert.doesNotMatch(outside, /\.emoji-grid\s*\{/);
    assert.doesNotMatch(outside, /\.emoji-category-grid\s*\{/);
    assert.doesNotMatch(outside, /\.sticker-grid-layout\s*\{/);
});

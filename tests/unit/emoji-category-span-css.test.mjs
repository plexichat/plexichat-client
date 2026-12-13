/**
 * The picker's single category must span the outer picker grid.
 *
 * Both EmojiPicker and StickerPicker render exactly one `.emoji-category`
 * as a direct child of `#emoji-grid` / `#sticker-grid`, and both panels
 * carry the `.emoji-grid` class: a `repeat(8, 1fr)` grid. The category had
 * no span rule (unlike `.emoji-empty` and the `.pcx-menu-loading` bar,
 * which already span), so it auto-placed into the first track only and
 * took its width from the inner grid's min-content instead of the panel:
 * the sticker layout's min-content (3 x 80px tiles + 2 x 8px gaps + 16px
 * padding = 272px) left a dead strip inside the ~302px panel content box,
 * and the emoji layout's min-content (8 x 36px tiles + 7 x 2px gaps + 4px
 * padding = 306px) inflated the first `1fr` track past the panel, only
 * appearing full-width because paint containment clipped the overflow.
 * Span the category across all tracks and drop its automatic minimum size
 * (`min-width: 0`) so the spanned min-content cannot re-inflate them; in
 * the narrow 1-column stacking layout `1 / -1` is still the full row.
 *
 * Reads the stylesheets and renderer as text - scalar assertions only,
 * no DOM construction and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/components/emoji-picker.css'));
const responsive = stripComments(read('src/css/utilities/responsive.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const js = read('src/js/ui/pickers.js');

/** Declaration block for an exact selector in a (possibly grouped) rule. */
function blockFor(source, selector) {
    for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

function tokenPx(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token --${name}`);
    let value = match[1].trim();
    if (value.startsWith('var(')) {
        return tokenPx(value.match(/var\(\s*(--[\w-]+)\s*\)/)[1].slice(2));
    }
    const px = Number.parseFloat(value);
    assert.ok(Number.isFinite(px), `token --${name} is not a length: ${value}`);
    return px;
}

test('non-vacuity: the outer panel is an 8-column grid hosting one category', () => {
    const outer = blockFor(css, '.emoji-grid');
    assert.match(outer, /display:\s*grid\s*;/);
    assert.match(outer, /grid-template-columns:\s*repeat\(8,\s*1fr\)\s*;/);
    // Both panels are that grid, and each render mounts a single category.
    assert.match(js, /<div id="emoji-grid" class="emoji-grid"><\/div>/);
    assert.match(js, /<div id="sticker-grid" class="emoji-grid"><\/div>/);
    assert.match(js, /<div class="emoji-category"><div class="emoji-category-title">Server Emojis<\/div>/);
    assert.match(js, /<div class="emoji-category"><div class="emoji-category-title">\$\{escapeHtml\(currentPack\.name\)\}<\/div><div class="emoji-category-grid sticker-grid-layout">/);
    // The base category rule itself carries no span (the bug premise).
    assert.doesNotMatch(blockFor(css, '.emoji-category'), /grid-column/);
});

test('without the span, the inner grids size the category wrong both ways', () => {
    const pickerContent = pxIn(blockFor(css, '.emoji-picker'), 'width') - 2; // 1px borders
    const panelContent = pickerContent - 2 * tokenPx('space-sm'); // #emoji-grid padding
    assert.equal(panelContent, 302);

    const emojiGrid = blockFor(css, '.emoji-category-grid');
    const emojiMinContent = 8 * pxIn(blockFor(css, '.emoji-item'), 'width')
        + 7 * pxIn(emojiGrid, 'gap') + 4; // padding: 0 2px
    assert.equal(emojiMinContent, 306);
    assert.ok(emojiMinContent > panelContent,
        'emoji category min-content alone overflows the panel content box');

    const stickerLayout = blockFor(css, '.sticker-grid-layout');
    assert.match(stickerLayout, /grid-template-columns:\s*repeat\(3,\s*1fr\)/);
    const tile = js.match(/style="width:\s*(\d+)px;\s*height:\s*\d+px;/);
    assert.ok(tile, 'sticker tile inline size not found');
    const stickerMinContent = 3 * Number(tile[1])
        + 2 * pxIn(stickerLayout, 'gap') + 2 * pxIn(stickerLayout, 'padding');
    assert.equal(stickerMinContent, 272);
    assert.ok(stickerMinContent < panelContent,
        'sticker category stops short of the panel width without a span');
});

test('the category spans the full outer grid and may shrink to the panel', () => {
    const block = blockFor(css, '.emoji-grid > .emoji-category');
    assert.match(block, /grid-column:\s*1\s*\/\s*-1\s*;/);
    assert.match(block, /min-width:\s*0\s*;/);
});

test('the span stays the full row in the narrow one-column stacking layout', () => {
    const marker = '@media (width <= 768px)';
    const start = responsive.indexOf(marker);
    assert.notEqual(start, -1, 'missing narrow-width media query');
    let depth = 0;
    let end = -1;
    for (let i = responsive.indexOf('{', start); i < responsive.length; i++) {
        if (responsive[i] === '{') depth++;
        if (responsive[i] === '}' && --depth === 0) { end = i; break; }
    }
    assert.notEqual(end, -1, 'unbalanced narrow-width media query');
    const narrow = responsive.slice(start, end);
    assert.match(blockFor(narrow, '.emoji-grid'), /grid-template-columns:\s*1fr\s*;/);
});

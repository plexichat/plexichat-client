/**
 * Emoji / sticker picker loading placeholders must span their grid row.
 *
 * `.emoji-grid` (and the Server category's nested `.emoji-category-grid`) are
 * `repeat(8, 1fr)` grids. EmojiPicker._renderPicker() mounts
 * `renderMenuLoading()` inside the Server category grid while server emojis
 * load, and StickerPicker._renderPicker() mounts it directly into
 * `#sticker-grid.emoji-grid` while sticker packs load. `.pcx-menu-loading` is
 * `width: 100%; min-width: 0`, so without a span rule the bar was confined to
 * a single ~36px track: a 28px spinner plus a message wrapped into a tall
 * one-character-wide strip. The neighbouring `.emoji-empty` state already
 * spans the row; the loading state now does too.
 *
 * Reads the stylesheet and renderer as text - scalar/attribute assertions
 * only, no DOM construction and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const js = fs.readFileSync(
    new URL('../../src/js/ui/pickers.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector in a (possibly grouped) rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('non-vacuity: both picker grids are 8-column grids', () => {
    for (const selector of ['.emoji-grid', '.emoji-category-grid']) {
        const block = blockFor(selector);
        assert.match(block, /display:\s*grid\s*;/, `${selector} is still a grid`);
        assert.match(
            block,
            /grid-template-columns:\s*repeat\(8,\s*1fr\)\s*;/,
            `${selector} still has 8 columns to span`,
        );
    }
});

test('the picker really mounts the loading bar into those grids', () => {
    assert.match(js, /emoji-category-grid[^`]*renderMenuLoading\('Loading server emoji\.\.\.'\)/s,
        'Server category loading bar is no longer a child of .emoji-category-grid');
    assert.match(js, /grid\.innerHTML = renderMenuLoading\('Loading stickers\.\.\.'\)/,
        'sticker loading bar is no longer mounted into #sticker-grid');
});

test('the loading bar spans the full row in both picker grids', () => {
    for (const selector of [
        '.emoji-grid > .pcx-menu-loading',
        '.emoji-category-grid > .pcx-menu-loading',
    ]) {
        assert.match(blockFor(selector), /grid-column:\s*1\s*\/\s*-1\s*;/, selector);
    }
});

test('the empty state keeps its full-row span', () => {
    assert.match(blockFor('.emoji-empty'), /grid-column:\s*1\s*\/\s*-1\s*;/);
});

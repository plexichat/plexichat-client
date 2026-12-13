/**
 * The emoji/sticker picker popover must keep the height its positioning
 * code assumes, in every state (loading, empty, loaded).
 *
 * `.emoji-picker` carried only `max-height: 350px`, so its height was
 * content-driven, while both `show()` implementations in pickers.js place
 * the panel with a hard-coded `pickerHeight = 350`. The sticker panel's
 * own cap made the full sticker picker 55px header + 200px grid = 255px
 * (95px short of the assumed height, floating detached above the
 * composer), the loading bars and empty states shrank it further, and
 * the emoji panel's 55 + 300 = 355px total exceeded the 350px cap so
 * its bottom sat clipped under `overflow: hidden` with no way to scroll
 * the clipped strip into view. At short viewports the 350px cap could
 * also exceed the viewport height itself.
 *
 * Fix: the popover is a fixed-height flex column
 * (`height: min(350px, calc(100vh - 20px))`, mirroring the existing
 * `max-width: calc(100vw - 20px)` cap), the header is pinned
 * (`flex: none`) and both grid panels flex (`flex: 1 1 auto`,
 * `min-height: 0`, per-panel max-heights dropped) so the grid takes
 * exactly the remaining space and scrolls internally in every state.
 *
 * Reads the stylesheet and renderer as text - scalar assertions only,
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
const js = read('src/js/ui/pickers.js');

/** Declaration block for an exact selector (grouped rules included). */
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

const picker = blockFor(css, '.emoji-picker');
const header = blockFor(css, '.emoji-picker-header');
const tabs = blockFor(css, '.emoji-picker-tabs');
const tab = blockFor(css, '.emoji-tab');
// 8px header padding + 3px tabs padding + 32px tab + 1px bottom border.
const headerHeight = 2 * pxIn(header, 'padding')
    + 2 * pxIn(tabs, 'padding') + pxIn(tab, 'height') + 1;

test('non-vacuity: positioning assumes 350px and the old caps disagreed', () => {
    const assumed = [...js.matchAll(/pickerHeight = (\d+)/g)].map(m => Number(m[1]));
    assert.equal(assumed.length, 2, 'both pickers position with a fixed height');
    assert.deepEqual(assumed, [350, 350]);

    // Old geometry: content-driven height under a 350px cap.
    assert.equal(headerHeight, 55);
    const emojiTotal = headerHeight + pxIn(blockFor(css, '#emoji-grid'), 'max-height');
    const stickerTotal = headerHeight + pxIn(blockFor(css, '.emoji-grid'), 'max-height');
    assert.equal(emojiTotal, 355, 'emoji header + grid overflowed the 350px popover');
    assert.ok(emojiTotal > assumed[0]);
    assert.equal(stickerTotal, 255, 'full sticker picker fell 95px short of 350px');
    assert.equal(assumed[0] - stickerTotal, 95);
});

test('the popover is a fixed-height flex column capped to the viewport', () => {
    assert.match(picker, /display:\s*flex\s*;/);
    assert.match(picker, /flex-direction:\s*column\s*;/);
    assert.match(
        picker,
        /height:\s*min\(350px,\s*calc\(100vh\s*-\s*20px\)\)\s*;/,
        'height must match the assumed 350px and never exceed the viewport',
    );
    // Preferred width and its viewport cap are untouched.
    assert.match(picker, /width:\s*320px\s*;/);
    assert.match(picker, /max-width:\s*calc\(100vw\s*-\s*20px\)\s*;/);
    assert.match(picker, /overflow:\s*hidden\s*;/);
    // The hidden state still wins over the new flex display.
    assert.match(blockFor(css, '.emoji-picker.hidden'), /display:\s*none\s*;/);
});

test('the header is pinned and both grids flex the remaining space', () => {
    assert.match(header, /flex:\s*none\s*;/, 'tab strip must not shrink or clip');

    const flexed = blockFor(css, '#emoji-grid');
    // blockFor returns the first rule for the selector; the flex rule is
    // the grouped one, so check it via the sticker id as well.
    for (const selector of ['#emoji-grid', '#sticker-grid']) {
        const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
            .filter(m => m[1].split(',').map(s => s.trim()).includes(selector))
            .map(m => m[2])
            .join('\n');
        assert.match(blocks, /flex:\s*1\s+1\s+auto\s*;/, selector);
        assert.match(blocks, /min-height:\s*0\s*;/, `${selector} must be able to shrink`);
        assert.match(blocks, /max-height:\s*none\s*;/, `${selector} flex sizing must win over its old cap`);
    }
    assert.ok(flexed.length > 0);
    // Both panels carry the .emoji-grid class, which keeps them the
    // internal scrollport under the flex sizing.
    assert.match(blockFor(css, '.emoji-grid'), /overflow-y:\s*auto\s*;/);
    assert.match(blockFor(css, '#emoji-grid'), /overflow-y:\s*auto\s*;/);
    assert.match(js, /<div id="emoji-grid" class="emoji-grid"><\/div>/);
    assert.match(js, /<div id="sticker-grid" class="emoji-grid"><\/div>/);
});

test('scalar geometry: the flexed grid always gets positive scrollable space', () => {
    const cap = 350;
    // Border-box popover: 1px borders consume 2px of the 350px height.
    const gridAtCap = (cap - 2) - headerHeight;
    assert.equal(gridAtCap, 293, 'emoji grid scrolls the space below the pinned header');
    assert.ok(gridAtCap > 0);

    // At a 320px-tall viewport the vh cap shrinks the popover, not the header.
    const shortViewport = Math.min(cap, 320 - 20);
    const gridAtShort = (shortViewport - 2) - headerHeight;
    assert.equal(shortViewport, 300);
    assert.equal(gridAtShort, 243);
    assert.ok(gridAtShort > 0, 'grid keeps a usable scrollport at short heights');
});

test('the fix is geometry-only: no colour or type declarations in the flex rules', () => {
    const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(m => m[1].includes('#sticker-grid') && m[2].includes('flex: 1 1 auto'))
        .map(m => m[2])
        .join('\n');
    assert.doesNotMatch(blocks, /\bcolor\s*:/);
    assert.doesNotMatch(blocks, /\bfont-size\s*:/);
    assert.match(header, /flex:\s*none\s*;/);
    assert.doesNotMatch(header, /flex:\s*0\s+0\s+auto\s*;\s*height/, 'header stays content-height');
});

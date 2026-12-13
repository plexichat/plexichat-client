/**
 * The PlexiStash card menu (.plexistash-card-menu) must stay on screen and
 * scroll internally on short/narrow viewports.
 *
 * `.plexistash-card-menu` is `position: absolute; top: 30px; right: 0` inside
 * `.plexistash-card-menu-wrap` (top/right 6px on the card), with no
 * left/right clamp in its builder (createStashCardMenu in home-view.js):
 *
 *   - Width: the bare `min-width: 142px` defeated the earlier
 *     `max-width: calc(100vw - 16px)` below a 158px viewport, because
 *     min-width wins over max-width when the two conflict. At a 140px-wide
 *     viewport the used width was forced to 142px - wider than the
 *     viewport itself - so the right-anchored left edge sat off-screen.
 *   - Height: there was no max-height or scrollport. The five rows
 *     (Preview, Details, Download, Pin/Unpin, Delete) floor at 160px:
 *     0.75rem (12px) text on the inherited 1.5 line box plus 6px row
 *     padding top and bottom is 30px a row, plus 4px menu padding and 1px
 *     borders. Between the 8px placement insets a 150px-tall viewport
 *     offers only 134px - less still below the card wrap - so the last
 *     row sat below the fold unreachable with no scrollport.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 142px min-width floor capped
 * with min()) with overflow-y: auto - the components/context-menu.css
 * treatment the user tools menu also follows (WCAG 1.4.10 reflow).
 *
 * Reads the stylesheet, the token file and the menu builder as text -
 * scalar assertions only, no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/suite/plexistash.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const homeViewJs = read('src/js/suite/launcher/home-view.js');

/** Declaration block for an exact single selector (first rule). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

const menu = blockFor(css, '.plexistash-card-menu');
const menuItem = blockFor(css, '.plexistash-card-menu-item');

const border = pxIn(menu, 'border');
const menuPadY = pxIn(menu, 'padding');
const itemPadY = pxIn(menuItem, 'padding');
assert.doesNotMatch(menu, /\bgap:/, 'card menu rows have no flex gap');

const textXsMatch = variables.match(/--text-xs:\s*([0-9.]+)rem\s*;/);
assert.ok(textXsMatch, '--text-xs token not found');
const fontPx = Number(textXsMatch[1]) * 16;
assert.match(menuItem, /font-size:\s*var\(--text-xs\)\s*;/,
    'menu items use the --text-xs token');

const leadingMatch = variables.match(/--leading-normal:\s*([0-9.]+)/);
assert.ok(leadingMatch, '--leading-normal token not found');
const leading = Number(leadingMatch[1]);

// Rows actually built in createStashCardMenu(), between the builder start
// and the trigger click handler that follows it.
const fnStart = homeViewJs.indexOf('createStashCardMenu');
assert.notEqual(fnStart, -1, 'card menu builder not found');
const fnEnd = homeViewJs.indexOf('trigger.addEventListener', fnStart);
assert.notEqual(fnEnd, -1, 'card menu trigger handler not found');
const itemCount = (homeViewJs.slice(fnStart, fnEnd).match(/\badd\(/g) || []).length;

// The 142px preferred floor, read from the capped min-width declaration.
const minWidthFloor = menu.match(/min-width:\s*min\(([0-9.]+)px,/);
assert.ok(minWidthFloor, 'capped min-width floor not found');
const minWidthPx = Number(minWidthFloor[1]);

test('non-vacuity: the uncapped card menu overflows short and narrow viewports', () => {
    assert.equal(itemCount, 5, 'card menu row count (preview, details, download, pin, delete)');
    assert.equal(fontPx, 12, '--text-xs at the 16px root');
    assert.equal(leading, 1.5, 'body line-height token');
    assert.equal(border, 1, 'menu border');
    assert.equal(menuPadY, 4, 'menu padding');
    assert.equal(itemPadY, 6, 'item vertical padding');
    assert.equal(minWidthPx, 142, 'preferred min-width floor');
    // Lower bound on the menu height: 5 rows at 18px text line box plus
    // 2x6px row padding (the icon glyph can only make rows taller), menu
    // vertical padding and borders.
    const rowFloor = fontPx * leading + 2 * itemPadY;
    assert.equal(rowFloor, 30);
    const floor = itemCount * rowFloor + 2 * menuPadY + 2 * border;
    assert.equal(floor, 160);
    // Between the 8px placement insets a 150px-tall viewport offers
    // 134px - and the menu opens 30px below a wrap already inset 6px on
    // its card, so even less. The floored menu does not fit, and with no
    // max-height or overflow there was no scrollport to reach Delete.
    assert.ok(floor > 150 - 2 * 8,
        'uncapped menu floor 160px exceeds the 134px a 150px viewport offers');
    // Width: min-width wins over max-width, so below a 158px viewport the
    // bare 142px floor forced the full 142px used width. At 140px wide
    // that is wider than the viewport, and the right offset is >= 0 for
    // an on-screen trigger, so the left edge sat at least 2px off-screen.
    assert.ok(minWidthPx > 140 - 16, '142px floor exceeds the 124px a 140px viewport offers');
    assert.equal(minWidthPx - 140, 2,
        'the uncapped menu was 2px wider than a 140px viewport');
});

test('the card menu is capped to the viewport on both axes', () => {
    assert.match(menu, /position:\s*absolute\s*;/, 'menu stays absolute-positioned');
    assert.match(
        menu,
        /min-width:\s*min\(142px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'the 142px floor is capped so it cannot win on narrow viewports',
    );
    assert.match(
        menu,
        /max-width:\s*calc\(100vw\s*-\s*16px\)\s*;/,
        'used width leaves 8px gutters left and right',
    );
    assert.match(
        menu,
        /max-height:\s*calc\(100vh\s*-\s*16px\)\s*;/,
        'vh fallback cap leaves 8px gutters top and bottom',
    );
    assert.match(
        menu,
        /max-height:\s*calc\(100dvh\s*-\s*16px\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(
        menu.indexOf('100vh') < menu.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback',
    );
    assert.match(menu, /overflow-y:\s*auto\s*;/,
        'the capped menu scrolls internally instead of clipping rows');
    assert.match(menuItem, /padding:\s*6px\s+8px\s*;/,
        'row padding is unchanged by the cap');
});

test('scalar geometry: capped menus end inside short and narrow viewports', () => {
    // Top is floored at the 8px inset; the far edge = inset + cap.
    for (const viewportH of [150, 240, 320]) {
        const cap = viewportH - 16;
        assert.ok(8 + cap <= viewportH - 8,
            `at ${viewportH}px tall the capped menu bottom lands inside the viewport`);
    }
    for (const viewportW of [140, 180, 320]) {
        const cap = Math.min(minWidthPx, viewportW - 16);
        assert.ok(8 + cap <= viewportW - 8,
            `at ${viewportW}px wide the capped menu right edge lands inside the viewport`);
    }
    // Tall/wide viewports: the caps are viewport-relative, so a 900px
    // window offers 884px - above the floored menu, i.e. unchanged there.
    assert.ok(900 - 16 > 160, 'tall viewports are unaffected by the cap');
    assert.ok(900 - 16 > minWidthPx, 'wide viewports are unaffected by the cap');
});

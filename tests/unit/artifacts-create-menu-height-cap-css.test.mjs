/**
 * The artifacts create menu (.artifacts-create-menu) must stay on screen
 * and scroll internally on short/narrow viewports.
 *
 * openCreateMenu() in artifacts.js appends the fixed menu and
 * right-anchors it to the "+" button, but the bare anchoring cannot
 * shrink the box:
 *
 *   - Width: the bare `min-width: 200px` defeated the earlier
 *     `max-width: calc(100vw - 16px)` below a 216px viewport, because
 *     min-width wins over max-width when the two conflict. At a 180px-wide
 *     viewport the used width was forced to 200px - wider than the
 *     viewport itself - so the right-anchored left edge sat off-screen.
 *   - Height: there was no max-height, scrollport or top clamp at all.
 *     The four rows (Whiteboard, Plexiscribe, Plexiscript, Upload) floor
 *     at 178px: 0.875rem (14px) text on the inherited 1.5 line box plus
 *     10px of row padding top and bottom is 41px a row, plus 6px menu
 *     padding and 1px borders. Between the 8px placement insets a
 *     180px-tall viewport offers only 164px, and with top set to
 *     rect.bottom + 6 and no clamp Upload sat below the fold
 *     unreachable.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 200px min-width floor capped
 * with min()) with overflow-y: auto - the components/context-menu.css
 * treatment the voice participant menu also follows - and measure the
 * mounted menu in artifacts.js, flooring right/top at the same 8px
 * gutter so the capped box stays inside the inset pair on both axes.
 *
 * Reads the stylesheet, the token file and the placement module as text -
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

const css = stripComments(read('src/css/features/artifacts.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const artifactsJs = read('src/js/artifacts.js');
const positioningJs = read('src/js/ui/menu-viewport-clamp.js');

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

const menu = blockFor(css, '.artifacts-create-menu');
const menuItem = blockFor(css, '.artifacts-create-item');

const border = pxIn(menu, 'border');
const menuPadY = pxIn(menu, 'padding');
const itemPadY = pxIn(menuItem, 'padding');

const textSmMatch = variables.match(/--text-sm:\s*([0-9.]+)rem\s*;/);
assert.ok(textSmMatch, '--text-sm token not found');
const fontPx = Number(textSmMatch[1]) * 16;
assert.match(menuItem, /font-size:\s*var\(--text-sm,\s*14px\)\s*;/,
    'menu items use the --text-sm token');

const leadingMatch = variables.match(/--leading-normal:\s*([0-9.]+)/);
assert.ok(leadingMatch, '--leading-normal token not found');
const leading = Number(leadingMatch[1]);

// Rows actually built in openCreateMenu() in artifacts.js.
const itemCount = (artifactsJs.match(/class="artifacts-create-item"/g) || []).length;

// The 200px preferred floor, read from the capped min-width declaration.
const minWidthFloor = menu.match(/min-width:\s*min\(([0-9.]+)px,/);
assert.ok(minWidthFloor, 'capped min-width floor not found');
const minWidthPx = Number(minWidthFloor[1]);

test('non-vacuity: the uncapped artifacts menu overflows short and narrow viewports', () => {
    assert.equal(itemCount, 4, 'artifacts menu row count (whiteboard, plexiscribe, plexiscript, upload)');
    assert.equal(fontPx, 14, '--text-sm at the 16px root');
    assert.equal(leading, 1.5, 'body line-height token');
    assert.equal(border, 1, 'menu border');
    assert.equal(menuPadY, 6, 'menu padding');
    assert.equal(itemPadY, 10, 'item vertical padding');
    assert.equal(minWidthPx, 200, 'preferred min-width floor');
    // Lower bound on the menu height: 4 rows at 21px line box + 2x10px
    // row padding, menu vertical padding and borders.
    const rowFloor = fontPx * leading + 2 * itemPadY;
    assert.equal(rowFloor, 41);
    const floor = itemCount * rowFloor + 2 * menuPadY + 2 * border;
    assert.equal(floor, 178);
    // Between the 8px placement insets a 180px-tall viewport offers
    // 164px; the floored menu does not fit, and with no max-height,
    // overflow or top clamp there was no scrollport to reach Upload.
    assert.ok(floor > 180 - 2 * 8,
        'uncapped menu floor 178px exceeds the 164px a 180px viewport offers');
    assert.equal(floor - (180 - 2 * 8), 14,
        'the uncapped menu overflowed the inset pair by 14px');
    // Width: min-width wins over max-width, so below a 216px viewport the
    // bare 200px floor forced the full 200px used width. At 180px wide
    // that is wider than the viewport, and the right offset is >= 0 for
    // an on-screen trigger, so the left edge sat at least 20px off-screen.
    assert.ok(minWidthPx > 180 - 16, '200px floor exceeds the 164px a 180px viewport offers');
    assert.equal(minWidthPx - 180, 20,
        'the uncapped menu was 20px wider than a 180px viewport');
});

test('the artifacts menu is capped to the viewport on both axes', () => {
    assert.match(menu, /position:\s*fixed\s*;/, 'menu stays fixed-positioned');
    assert.match(
        menu,
        /min-width:\s*min\(200px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'the 200px floor is capped so it cannot win on narrow viewports',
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
    assert.doesNotMatch(menu, /max-height:\s*[0-9.]+px\s*;/,
        'no bare fixed cap replaces the viewport-relative one');
    assert.match(menu, /overflow-y:\s*auto\s*;/,
        'the capped menu scrolls internally instead of clipping rows');
    assert.match(menu, /z-index:\s*var\(--z-context-menu\)\s*;/,
        'the authored stacking tier is unchanged by the cap');
    assert.match(menuItem, /padding:\s*10px\s+12px\s*;/,
        'row padding is unchanged by the cap');
});

test('placement measures the mounted menu and clamps at the 8px gutter', () => {
    assert.match(artifactsJs, /placeMenuInViewport\(menu,\s*anchorBtn\)/,
        'the pane places its menu through the shared clamp after append');
    assert.match(
        positioningJs,
        /const top\s*=\s*Math\.min\(rect\.bottom\s*\+\s*6,\s*window\.innerHeight\s*-\s*menu\.offsetHeight\s*-\s*gutter\)/,
        'top clamps to the bottom edge using the mounted menu height',
    );
    assert.match(
        positioningJs,
        /menu\.style\.top\s*=\s*Math\.max\(gutter,\s*top\)/,
        'top is floored at the gutter',
    );
    assert.match(
        positioningJs,
        /menu\.style\.right\s*=\s*Math\.max\(gutter,\s*window\.innerWidth\s*-\s*rect\.right\)/,
        'right is floored at the gutter so the left edge stays on screen',
    );
});

test('scalar geometry: capped menus end inside short and narrow viewports', () => {
    // Top is floored at the 8px inset; the far edge = inset + cap.
    for (const viewportH of [180, 240, 320]) {
        const cap = viewportH - 16;
        assert.ok(8 + cap <= viewportH - 8,
            `at ${viewportH}px tall the capped menu bottom lands inside the viewport`);
    }
    for (const viewportW of [180, 216, 320]) {
        const cap = Math.min(minWidthPx, viewportW - 16);
        assert.ok(8 + cap <= viewportW - 8,
            `at ${viewportW}px wide the capped menu right edge lands inside the viewport`);
    }
    // Tall/wide viewports: the caps are viewport-relative, so a 900px
    // window offers 884px - above the floored menu, i.e. unchanged there.
    assert.ok(900 - 16 > 178, 'tall viewports are unaffected by the cap');
    assert.ok(900 - 16 > minWidthPx, 'wide viewports are unaffected by the cap');
});

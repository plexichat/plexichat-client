/**
 * The suite settings menu (.suite-settings-menu) must stay on screen and
 * scroll internally on short/narrow viewports.
 *
 * `.suite-settings-menu` is `position: absolute; top: calc(100% + 6px);
 * inset-inline-end: 0` (the physical right edge in LTR) under the ribbon
 * Settings button, inside the overflow-hidden,
 * 100dvh suite frame. Two caps were missing:
 *
 *   - Width: the bare `min-width: 210px` defeated the earlier
 *     `max-width: calc(100vw - 16px)` below a 226px viewport, because
 *     min-width wins over max-width when the two conflict. At a 180px-wide
 *     viewport the used width was forced to 210px - wider than the
 *     viewport itself - so the inline-end-anchored opposite edge sat off-screen.
 *   - Height: there was no max-height or scrollport. The nine menu rows
 *     (Account settings, Sum, Scribe, Script, Board, Stash, Suite home,
 *     Keyboard shortcuts, Back to Chat) floor at ~382px: 0.85rem text on
 *     the inherited 1.5 line box plus 8px row padding top and bottom is
 *     36.4px a row, plus the "App settings" heading (27px with margins),
 *     the separator (13px with margins), 6px menu padding and 1px
 *     borders. Between the 8px placement insets a 180px-tall viewport
 *     offers only 164px, and the menu opens below the ribbon, so the
 *     last items sat below the fold unreachable with no scrollport.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 210px min-width floor capped
 * with min()) with overflow-y: auto - the components/context-menu.css
 * treatment the artifacts create menu also follows (WCAG 1.4.10 reflow).
 * The menu is CSS-anchored (inset-inline-end: 0 at the ribbon's trailing
 * group), so no JS placement floor exists to add; the capped width keeps the
 * opposite edge on screen and the internal scrollport reaches the last rows.
 *
 * Reads the stylesheet, the token file and the suite markup as text -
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

const css = stripComments(read('src/css/layout/suite-shell.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const suiteHtml = read('src/suite.html');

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

const menu = blockFor(css, '.suite-settings-menu');
// The item rule is a selector list (`.suite-settings-menu a,\n... button {`).
const itemStart = css.indexOf('.suite-settings-menu a,');
assert.notEqual(itemStart, -1, 'missing item rule: .suite-settings-menu a,');
const itemOpen = css.indexOf('{', itemStart);
const itemClose = css.indexOf('}', itemOpen);
const menuItem = css.slice(itemOpen + 1, itemClose);
const heading = blockFor(css, '.suite-settings-heading');
const sep = blockFor(css, '.suite-settings-sep');

const border = pxIn(menu, 'border');
const menuPadY = pxIn(menu, 'padding');
const itemPadY = pxIn(menuItem, 'padding');
const headingPadTop = Number(heading.match(/margin:\s*([0-9.]+)px/)[1]);
const headingPadBottom = Number(heading.match(/margin:\s*[0-9.]+px\s+[0-9.]+px\s+([0-9.]+)px/)[1]);
const sepHeight = pxIn(sep, 'height');
const sepMarginY = Number(sep.match(/margin:\s*([0-9.]+)px/)[1]);

const itemFontMatch = menuItem.match(/font-size:\s*([0-9.]+)rem\s*;/);
assert.ok(itemFontMatch, 'menu items carry a rem font-size');
const fontPx = Number(itemFontMatch[1]) * 16;
const headingFontPx = pxIn(heading, 'font-size');

const leadingMatch = variables.match(/--leading-normal:\s*([0-9.]+)/);
assert.ok(leadingMatch, '--leading-normal token not found');
const leading = Number(leadingMatch[1]);

// Rows actually shipped in the #suite-settings-menu markup in suite.html:
const menuStart = suiteHtml.indexOf('id="suite-settings-menu"');
assert.notEqual(menuStart, -1, 'suite settings menu markup not found');
const menuEnd = suiteHtml.indexOf('>Back to Chat</a>', menuStart);
assert.notEqual(menuEnd, -1, 'last menu item (Back to Chat) not found');
// The last item's role="menuitem" precedes its text, so it is inside the slice.
const itemCount = (suiteHtml.slice(menuStart, menuEnd).match(/role="menuitem"/g) || []).length;

// The 210px preferred floor, read from the capped min-width declaration.
const minWidthFloor = menu.match(/min-width:\s*min\(([0-9.]+)px,/);
assert.ok(minWidthFloor, 'capped min-width floor not found');
const minWidthPx = Number(minWidthFloor[1]);

test('non-vacuity: the uncapped suite settings menu overflows short and narrow viewports', () => {
    assert.equal(itemCount, 9, 'menu row count (account, 5 app settings, suite home, shortcuts, back to chat)');
    assert.ok(Math.abs(fontPx - 13.6) < 1e-9, '--item font 0.85rem at the 16px root');
    assert.equal(headingFontPx, 10, 'heading font-size');
    assert.equal(leading, 1.5, 'body line-height token');
    assert.equal(border, 1, 'menu border');
    assert.equal(menuPadY, 6, 'menu padding');
    assert.equal(itemPadY, 8, 'item vertical padding');
    assert.equal(minWidthPx, 210, 'preferred min-width floor');
    // Lower bound on the menu height: 9 rows at 20.4px line box + 2x8px
    // row padding, the heading and separator with their margins, menu
    // vertical padding and borders.
    const rowFloor = fontPx * leading + 2 * itemPadY;
    assert.ok(Math.abs(rowFloor - 36.4) < 1e-9, 'row floor is 36.4px');
    const headingFloor = headingFontPx * leading + headingPadTop + headingPadBottom;
    assert.equal(headingFloor, 27);
    const sepFloor = sepHeight + 2 * sepMarginY;
    assert.equal(sepFloor, 13);
    const floor = itemCount * rowFloor + headingFloor + sepFloor + 2 * menuPadY + 2 * border;
    assert.ok(Math.abs(floor - 381.6) < 1e-6, `menu floor is 381.6px (got ${floor})`);
    // Between the 8px placement insets a 180px-tall viewport offers
    // 164px - and the menu opens *below* the ribbon, so even less. The
    // floored menu does not fit, and with no max-height or overflow
    // there was no scrollport to reach Back to Chat.
    assert.ok(floor > 180 - 2 * 8,
        'uncapped menu floor 381.6px exceeds the 164px a 180px viewport offers');
    assert.ok(floor - (180 - 2 * 8) > 200,
        'the uncapped menu overflowed the inset pair by over 200px');
    // Width: min-width wins over max-width, so below a 226px viewport the
    // bare 210px floor forced the full 210px used width. At 180px wide
    // that is wider than the viewport itself.
    assert.ok(minWidthPx > 180 - 16, '210px floor exceeds the 164px a 180px viewport offers');
    assert.equal(minWidthPx - 180, 30,
        'the uncapped menu was 30px wider than a 180px viewport');
});

test('the suite settings menu is capped to the viewport on both axes', () => {
    assert.match(menu, /position:\s*absolute\s*;/, 'menu stays absolutely positioned');
    assert.match(menu, /top:\s*calc\(100%\s*\+\s*6px\)\s*;/, 'below-ribbon anchor is unchanged');
    assert.match(menu, /inset-inline-end:\s*0\s*;/, 'inline-end anchor is unchanged');
    assert.match(
        menu,
        /min-width:\s*min\(210px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'the 210px floor is capped so it cannot win on narrow viewports',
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
    assert.match(menuItem, /padding:\s*8px\s+10px\s*;/,
        'row padding is unchanged by the cap');
});

test('scalar geometry: capped menus fit short and narrow viewports', () => {
    // The cap leaves both 8px gutters: inset + cap lands on the far inset.
    for (const viewportH of [180, 240, 320]) {
        const cap = viewportH - 16;
        assert.ok(8 + cap <= viewportH - 8,
            `at ${viewportH}px tall the capped menu bottom lands inside the viewport`);
    }
    for (const viewportW of [180, 226, 320]) {
        const cap = Math.min(minWidthPx, viewportW - 16);
        assert.ok(8 + cap <= viewportW - 8,
            `at ${viewportW}px wide the capped menu right edge lands inside the viewport`);
    }
    // Tall/wide viewports: the caps are viewport-relative, so a 900px
    // window offers 884px - above the floored menu, i.e. unchanged there.
    assert.ok(900 - 16 > 381.6, 'tall viewports are unaffected by the cap');
    assert.ok(900 - 16 > minWidthPx, 'wide viewports are unaffected by the cap');
});

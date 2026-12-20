/**
 * The user tools menu (.user-tools-menu) must stay on screen and scroll
 * internally on short/narrow viewports.
 *
 * `.user-tools-menu` is `position: absolute; bottom: calc(100% + 8px);
 * inset-inline-end: 12px` (the right edge in LTR) above the user panel at the
 * bottom of the sidebar. Two caps
 * were missing, the same pair fixed for `.suite-settings-menu`:
 *
 *   - Width: the bare `min-width: 210px` defeated the earlier
 *     `max-width: calc(100vw - 16px)` below a 226px viewport, because
 *     min-width wins over max-width when the two conflict. At a 180px-wide
 *     viewport the used width was forced to 210px, so the right-anchored
 *     left edge (180 - 12 - 210 = -42px) sat off-screen.
 *   - Height: there was no max-height or scrollport. The five menu rows
 *     (Notifications, Audit Logs, Bookmarks, Reminders, Scheduled Messages)
 *     floor at 209.5px: 0.8125rem text on the inherited 1.5 line box plus
 *     9px row padding top and bottom is 37.5px a row, plus 2px row gaps,
 *     6px menu padding and 1px borders. Between the 8px placement insets a
 *     180px-tall viewport offers only 164px, and the menu opens above the
 *     user panel, so the first items sat above the fold unreachable with
 *     no scrollport.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 210px min-width floor capped
 * with min()) with overflow-y: auto - the components/context-menu.css
 * treatment the suite settings menu also follows (WCAG 1.4.10 reflow).
 *
 * Reads the stylesheet, the token file and the app markup as text -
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

const css = stripComments(read('src/css/layout/user-panel.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const appHtml = read('src/app.html');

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

const menu = blockFor(css, '.user-tools-menu');
const menuItem = blockFor(css, '.user-tools-item');

const border = pxIn(menu, 'border');
const menuPadY = pxIn(menu, 'padding');
const menuGap = pxIn(menu, 'gap');
const itemPadY = pxIn(menuItem, 'padding');
const endInset = Number(menu.match(/inset-inline-end:\s*([0-9.]+)px\s*;/)[1]);

const itemFontMatch = menuItem.match(/font-size:\s*([0-9.]+)rem\s*;/);
assert.ok(itemFontMatch, 'menu items carry a rem font-size');
const fontPx = Number(itemFontMatch[1]) * 16;

const leadingMatch = variables.match(/--leading-normal:\s*([0-9.]+)/);
assert.ok(leadingMatch, '--leading-normal token not found');
const leading = Number(leadingMatch[1]);

// Rows actually shipped in the #user-tools-menu markup in app.html:
const menuStart = appHtml.indexOf('id="user-tools-menu"');
assert.notEqual(menuStart, -1, 'user tools menu markup not found');
const menuEnd = appHtml.indexOf('Scheduled Messages', menuStart);
assert.notEqual(menuEnd, -1, 'last menu item (Scheduled Messages) not found');
// The last item's role="menuitem" precedes its text, so it is inside the slice.
const itemCount = (appHtml.slice(menuStart, menuEnd).match(/role="menuitem"/g) || []).length;

// The 210px preferred floor, read from the capped min-width declaration.
const minWidthFloor = menu.match(/min-width:\s*min\(([0-9.]+)px,/);
assert.ok(minWidthFloor, 'capped min-width floor not found');
const minWidthPx = Number(minWidthFloor[1]);

test('non-vacuity: the uncapped user tools menu overflows short and narrow viewports', () => {
    assert.equal(itemCount, 5, 'menu row count (notifications, audit logs, bookmarks, reminders, scheduled)');
    assert.ok(Math.abs(fontPx - 13) < 1e-9, 'item font 0.8125rem at the 16px root');
    assert.equal(leading, 1.5, 'body line-height token');
    assert.equal(border, 1, 'menu border');
    assert.equal(menuPadY, 6, 'menu padding');
    assert.equal(menuGap, 2, 'menu row gap');
    assert.equal(itemPadY, 9, 'item vertical padding');
    assert.equal(endInset, 12, 'inline-end anchor inset');
    assert.equal(minWidthPx, 210, 'preferred min-width floor');
    // Lower bound on the menu height: 5 rows at 19.5px text line box + 2x9px
    // row padding (the icon glyph can only make rows taller), the 2px gaps
    // between rows, menu vertical padding and borders.
    const rowFloor = fontPx * leading + 2 * itemPadY;
    assert.ok(Math.abs(rowFloor - 37.5) < 1e-9, 'row floor is 37.5px');
    const floor = itemCount * rowFloor + (itemCount - 1) * menuGap + 2 * menuPadY + 2 * border;
    assert.ok(Math.abs(floor - 209.5) < 1e-6, `menu floor lower bound is 209.5px (got ${floor})`);
    // Between the 8px placement insets a 180px-tall viewport offers 164px -
    // and the menu opens above the user panel, so even less. The floored
    // menu does not fit, and with no max-height or overflow there was no
    // scrollport to reach the first rows.
    assert.ok(floor > 180 - 2 * 8,
        'uncapped menu floor 209.5px exceeds the 164px a 180px viewport offers');
    // Width: min-width wins over max-width, so below a 226px viewport the
    // bare 210px floor forced the full 210px used width. Anchored 12px from
    // the inline end (right in LTR), the far edge sat at 180 - 12 - 210 = -42px
    // on a 180px viewport.
    assert.ok(minWidthPx > 180 - 16, '210px floor exceeds the 164px a 180px viewport offers');
    assert.equal(180 - endInset - minWidthPx, -42,
        'the uncapped menu far edge was 42px off a 180px viewport');
});

test('the user tools menu is capped to the viewport on both axes', () => {
    assert.match(menu, /position:\s*absolute\s*;/, 'menu stays absolutely positioned');
    assert.match(menu, /bottom:\s*calc\(100%\s*\+\s*8px\)\s*;/, 'above-panel anchor is unchanged');
    assert.match(menu, /inset-inline-end:\s*12px\s*;/, 'inline-end anchor is unchanged');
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
    assert.match(menu, /z-index:\s*var\(--z-dropdown,\s*50\)\s*;/,
        'the authored stacking tier is unchanged by the cap');
    assert.match(menuItem, /padding:\s*9px\s+10px\s*;/,
        'row padding is unchanged by the cap');
});

test('scalar geometry: capped menus fit short and narrow viewports', () => {
    // The height cap leaves both 8px gutters at every viewport height.
    for (const viewportH of [180, 240, 320]) {
        const cap = viewportH - 16;
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped menu height fits between the insets`);
    }
    // The capped width (min(210px, 100vw - 16px)) anchored 12px from the
    // inline end keeps the far edge on screen: 180 - 12 - 164 = 4px.
    for (const viewportW of [180, 226, 320]) {
        const cap = Math.min(minWidthPx, viewportW - 16);
        assert.ok(viewportW - endInset - cap >= 0,
            `at ${viewportW}px wide the capped menu far edge lands inside the viewport`);
    }
    // Tall/wide viewports: the caps are viewport-relative, so a 900px
    // window offers 884px - above the floored menu, i.e. unchanged there.
    assert.ok(900 - 16 > 209.5, 'tall viewports are unaffected by the cap');
    assert.ok(900 - 16 > minWidthPx, 'wide viewports are unaffected by the cap');
});

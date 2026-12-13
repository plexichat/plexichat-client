/**
 * The voice participant context menu (.voice-context-menu) must stay on
 * screen and scroll internally on short/narrow viewports.
 *
 * voice/ui.js measures the mounted menu and clamps left/top with an 8px
 * gutter, but clamping an offset cannot shrink the box:
 *
 *   - Width: the bare `min-width: 180px` defeated the earlier
 *     `max-width: calc(100vw - 16px)` below a 196px viewport, because
 *     min-width wins over max-width when the two conflict. At a 180px-wide
 *     viewport the used width was forced to the full 180px and the clamped
 *     left edge (floored at 8px) put the right edge 8px past the screen.
 *   - Height: there was no max-height or scrollport at all. The three rows
 *     (Mute @user, the volume slider row, View Profile) floor at 120.5px:
 *     0.8125rem (13px) text on the inherited 1.5 line box plus 8px of row
 *     padding top and bottom is 35.5px a row, plus 6px menu padding and
 *     1px borders. Between the 8px placement insets a 120px-tall viewport
 *     offers only 104px, so View Profile sat below the fold unreachable.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 180px min-width floor capped
 * with min()) with overflow-y: auto - the components/context-menu.css
 * treatment the PlexiScribe table menu also follows. The existing 8px
 * measured clamp in voice/ui.js then keeps the capped box inside the same
 * inset pair on both axes.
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

const css = stripComments(read('src/css/layout/user-panel.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const voiceJs = read('src/js/voice/ui.js');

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

const menu = blockFor(css, '.voice-context-menu');
const menuItem = blockFor(css, '.voice-context-menu-item');

const border = pxIn(menu, 'border');
const menuPadY = pxIn(menu, 'padding');
const itemPadY = pxIn(menuItem, 'padding');

const fontRem = menuItem.match(/font-size:\s*([0-9.]+)rem\s*;/);
assert.ok(fontRem, 'voice menu item font-size (rem) not found');
const fontPx = Number(fontRem[1]) * 16;

const leadingMatch = variables.match(/--leading-normal:\s*([0-9.]+)/);
assert.ok(leadingMatch, '--leading-normal token not found');
const leading = Number(leadingMatch[1]);

// Rows actually appended to the menu in voice/ui.js.
const appendMatch = voiceJs.match(/menu\.append\(([^)]*)\)\s*;/);
assert.ok(appendMatch, 'menu.append(...) call not found in voice/ui.js');
const itemCount = appendMatch[1].split(',').map((s) => s.trim()).filter(Boolean).length;
const rowClassCount = (voiceJs.match(/className = 'voice-context-menu-item'/g) || []).length;

// The 180px preferred floor, read from the capped min-width declaration.
const minWidthFloor = menu.match(/min-width:\s*min\(([0-9.]+)px,/);
assert.ok(minWidthFloor, 'capped min-width floor not found');
const minWidthPx = Number(minWidthFloor[1]);

test('non-vacuity: the uncapped voice menu overflows short and narrow viewports', () => {
    assert.equal(itemCount, 3, 'voice menu row count (mute, volume, profile)');
    assert.equal(rowClassCount, 3, 'rows carrying the voice-context-menu-item class');
    assert.equal(fontPx, 13, 'voice menu item font at the 16px root');
    assert.equal(leading, 1.5, 'body line-height token');
    assert.equal(border, 1, 'menu border');
    assert.equal(menuPadY, 6, 'menu padding');
    assert.equal(itemPadY, 8, 'item vertical padding');
    assert.equal(minWidthPx, 180, 'preferred min-width floor');
    // Lower bound on the menu height: 3 rows at 19.5px line box + 2x8px
    // row padding, menu vertical padding and borders. (The volume row's
    // range slider can only make the real menu taller.)
    const rowFloor = fontPx * leading + 2 * itemPadY;
    assert.equal(rowFloor, 35.5);
    const floor = itemCount * rowFloor + 2 * menuPadY + 2 * border;
    assert.equal(floor, 120.5);
    // Between the 8px placement insets a 120px-tall viewport offers 104px;
    // the floored menu does not fit, and with no max-height or overflow
    // there was no scrollport to reach View Profile.
    assert.ok(floor > 120 - 2 * 8,
        'uncapped menu floor 120.5px exceeds the 104px a 120px viewport offers');
    assert.equal(8 + floor - 120, 8.5,
        'the uncapped menu bottom sat 8.5px past the viewport edge');
    // Width: min-width wins over max-width, so below a 196px viewport the
    // bare 180px floor forced the full 180px used width. At 180px wide the
    // 8px-floored left edge put the right edge 8px past the screen.
    assert.ok(minWidthPx > 180 - 16, '180px floor exceeds the 164px a 180px viewport offers');
    assert.equal(8 + minWidthPx - 180, 8,
        'the uncapped menu right edge sat 8px past the viewport edge');
});

test('the voice menu is capped to the viewport on both axes', () => {
    assert.match(menu, /position:\s*fixed\s*;/, 'menu stays fixed-positioned');
    assert.match(
        menu,
        /min-width:\s*min\(180px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'the 180px floor is capped so it cannot win on narrow viewports',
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
    assert.match(menuItem, /padding:\s*8px\s+12px\s*;/,
        'row padding is unchanged by the cap');
});

test('placement still measures the mounted menu and clamps at the 8px gutter', () => {
    assert.match(voiceJs, /const margin\s*=\s*8\s*;/, 'the shared 8px gutter');
    assert.match(voiceJs, /const menuWidth\s*=\s*menu\.offsetWidth\s*;/);
    assert.match(voiceJs, /const menuHeight\s*=\s*menu\.offsetHeight\s*;/);
    assert.match(
        voiceJs,
        /Math\.max\(margin,\s*window\.innerWidth\s*-\s*menuWidth\s*-\s*margin\)/,
        'left is floored at the gutter and clamped to the right edge',
    );
    assert.match(
        voiceJs,
        /Math\.max\(margin,\s*window\.innerHeight\s*-\s*menuHeight\s*-\s*margin\)/,
        'top is floored at the gutter and clamped to the bottom edge',
    );
});

test('scalar geometry: capped menus end inside short and narrow viewports', () => {
    // Top/left are floored at the 8px inset; the far edge = inset + cap.
    for (const viewportH of [120, 180, 240]) {
        const cap = viewportH - 16;
        assert.ok(8 + cap <= viewportH - 8,
            `at ${viewportH}px tall the capped menu bottom lands inside the viewport`);
    }
    for (const viewportW of [180, 196, 320]) {
        const cap = Math.min(minWidthPx, viewportW - 16);
        assert.ok(8 + cap <= viewportW - 8,
            `at ${viewportW}px wide the capped menu right edge lands inside the viewport`);
    }
    // Tall/wide viewports: the caps are viewport-relative, so a 900px
    // window offers 884px - above the floored menu, i.e. unchanged there.
    assert.ok(900 - 16 > 120.5, 'tall viewports are unaffected by the cap');
    assert.ok(900 - 16 > minWidthPx, 'wide viewports are unaffected by the cap');
});

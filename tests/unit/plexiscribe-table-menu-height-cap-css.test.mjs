/**
 * The PlexiScribe table context menu (.plexiscribe-table-menu) must stay
 * on screen and scroll internally on short viewports.
 *
 * openTableMenu() in notes-ui.js places the fixed menu from the pointer
 * (or a keyboard invocation's anchor) with
 *   top = Math.min(y, window.innerHeight - items.length * 34 - 12)
 * but clamping an offset cannot shrink the box, and with no floor the
 * estimate went negative below a 250px viewport. The menu carried no
 * max-width, max-height or scrollport at all, and it is tall by
 * construction: the seven table actions at the --text-xs (0.75rem =
 * 12px) font on the inherited 1.5 line box plus 6px of row padding top
 * and bottom floor at 30px a row, with 2px flex gaps, 4px menu padding
 * and 1px borders - a 232px floor. Between the 8px placement insets a
 * 240px-tall viewport offers only 224px, so the last actions (Delete
 * table) sat below the fold with nowhere to scroll to.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 180px min-width floor capped
 * with min() so it cannot win below a 196px viewport) with
 * overflow-y: auto, matching components/context-menu.css, and floor the
 * placement at the same 8px inset in notes-ui.js so the measured top can
 * never go negative.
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

const css = stripComments(read('src/css/features/plexiscribe.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const notesJs = read('src/js/plexiscribe/notes-ui.js');

/** Declaration block following an anchor text (selector or group end). */
function blockAfter(source, anchor) {
    const at = source.indexOf(anchor);
    assert.ok(at !== -1, `missing anchor: ${anchor}`);
    const open = source.indexOf('{', at);
    assert.ok(open !== -1, `unterminated rule after: ${anchor}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated CSS block after: ${anchor}`);
}

/** Declaration block for an exact single selector (first rule). */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    return blockAfter(source, selector);
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

const menu = blockFor(css, '.plexiscribe-table-menu');
const menuButton = blockFor(css, '.plexiscribe-table-menu button');

const border = pxIn(menu, 'border');
const gapMatch = menu.match(/(?:^|;)\s*gap:\s*([0-9.]+)px\s*;/);
assert.ok(gapMatch, 'menu flex gap not found');
const gap = Number(gapMatch[1]);
const menuPadY = pxIn(menu, 'padding');
const buttonPadMatch = menuButton.match(/padding:\s*([0-9.]+)px/);
assert.ok(buttonPadMatch, 'button padding not found');
const buttonPadY = Number(buttonPadMatch[1]);

const textXsMatch = variables.match(/--text-xs:\s*([0-9.]+)rem/);
assert.ok(textXsMatch, '--text-xs rem token not found');
const textXsPx = Number(textXsMatch[1]) * 16;
const leadingMatch = variables.match(/--leading-normal:\s*([0-9.]+)/);
assert.ok(leadingMatch, '--leading-normal token not found');
const leading = Number(leadingMatch[1]);

// Table-menu item count, counted from the items array actually built.
const itemsAt = notesJs.indexOf('var items = [');
assert.ok(itemsAt !== -1, 'table menu items array not found');
const itemsEnd = notesJs.indexOf('\n    ];', itemsAt);
assert.ok(itemsEnd !== -1, 'table menu items array end not found');
const itemCount = (notesJs.slice(itemsAt, itemsEnd).match(/\{ label:/g) || []).length;

test('non-vacuity: the uncapped table menu overflows a short viewport', () => {
    assert.equal(itemCount, 7, 'table context menu item count');
    assert.equal(textXsPx, 12, '--text-xs at the 16px root');
    assert.equal(leading, 1.5, 'body line-height token');
    assert.equal(border, 1, 'menu border');
    assert.equal(gap, 2, 'menu flex gap');
    assert.equal(menuPadY, 4, 'menu padding');
    assert.equal(buttonPadY, 6, 'button vertical padding');
    // Lower bound on the menu height: 7 rows at 18px line box + 2x6px row
    // padding, 6 gaps, menu vertical padding and borders.
    const rowFloor = textXsPx * leading + 2 * buttonPadY;
    assert.equal(rowFloor, 30);
    const floor = itemCount * rowFloor + (itemCount - 1) * gap
        + 2 * menuPadY + 2 * border;
    assert.equal(floor, 232);
    // Between the 8px placement insets a 240px-tall viewport offers
    // 224px; the floored menu does not fit, and with no max-height or
    // overflow there was no scrollport to reach the last actions.
    assert.ok(floor > 240 - 2 * 8,
        'uncapped menu floor 232px exceeds the 224px a 240px viewport offers');
    assert.equal(8 + floor - (240 - 8), 8,
        'the uncapped menu bottom sat 8px past the inset bottom edge');
});

test('the table menu is capped to the viewport on both axes', () => {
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
        'the capped menu scrolls internally instead of clipping actions');
    assert.match(menu, /z-index:\s*var\(--z-suite-menu\)\s*;/,
        'the authored stacking tier is unchanged by the cap');
    assert.match(menuButton, /padding:\s*6px\s+10px\s*;/,
        'row padding is unchanged by the cap');
});

test('placement is floored at the 8px inset and still edge-clamped', () => {
    assert.match(
        notesJs,
        /menu\.style\.left\s*=\s*Math\.max\(8,\s*Math\.min\(x,\s*window\.innerWidth\s*-\s*180\)\)/,
        'left is floored at 8px and clamped to the right edge',
    );
    assert.match(
        notesJs,
        /menu\.style\.top\s*=\s*Math\.max\(8,\s*Math\.min\(y,\s*window\.innerHeight\s*-\s*items\.length\s*\*\s*34\s*-\s*12\)\)/,
        'top is floored at 8px and clamped to the bottom edge',
    );
});

test('scalar geometry: capped menus end inside short viewports', () => {
    // Top is floored at the 8px inset; bottom = inset + cap.
    for (const viewportH of [200, 240, 320]) {
        const cap = viewportH - 16;
        assert.ok(8 + cap <= viewportH - 8,
            `at ${viewportH}px tall the capped menu bottom lands inside the viewport`);
    }
    // Tall viewport: the cap is viewport-relative, so a 900px-tall
    // window offers 884px - above the floored menu height, i.e. the
    // authored menu height is unchanged there.
    assert.ok(900 - 16 > 232, 'tall viewports are unaffected by the cap');
    // The scrollport that remains at 240px tall still fits most rows:
    // cap 224px minus vertical padding and borders is 214px.
    assert.equal(240 - 16 - 2 * menuPadY - 2 * border, 214);
    assert.ok(240 - 16 - (2 * menuPadY + 2 * border) > 0,
        'menu never collapses to zero height at 240px tall');
    // Below a 196px-wide viewport the capped min-width tracks the
    // gutter cap instead of forcing overflow.
    assert.equal(Math.min(180, 320 - 16), 180);
    assert.equal(Math.min(180, 160 - 16), 144);
});

test('the fix is geometry-only: no colour or type declarations added', () => {
    assert.doesNotMatch(menu, /\bcolor\s*:/, 'no ink declaration added');
    assert.doesNotMatch(menu, /\bfont-size\s*:/, 'no type declaration added');
    assert.match(menu, /background:\s*var\(--bg-secondary\)\s*;/,
        'the authored fill declaration is unchanged');
});

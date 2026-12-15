/**
 * Narrow/short-viewport guard for the PlexiSum formula suggestion listbox
 * (.plexisum-formula-suggest).
 *
 * The listbox is `position: absolute; top: 100%; left: 0` inside the
 * relative formula bar. renderFormulaSuggestions() (editing.js) appends
 * one .plexisum-formula-suggest-item per match, capped by the builder at
 * eight functions plus four named ranges (12 rows). Each row floors at
 * 31px (--text-sm 14px on the inherited 1.5 line box plus 5px row padding
 * top and bottom), so the content floor is 12 * 31 + 8px container padding
 * + 2px borders = 382px - the fixed 240px max-height already made it a
 * scrollport by design.
 *
 * Two defects remained after that cap: the bare `min-width: 220px` floor
 * had no max-width opposite it, so a long unbreakable function or
 * named-range label sized the shrink-to-fit box past a narrow viewport
 * (220px alone exceeds the 164px between the 8px gutters of a 180px
 * viewport); and the fixed 240px max-height exceeded the 224px a
 * 240px-tall viewport offers between the gutters, with strictly less
 * available below the formula bar - the last suggestions sat below the
 * fold outside the scrollport's reachable box.
 *
 * Fix: cap the floor and the used width to the viewport minus both 8px
 * gutters (min-width: min(220px, calc(100vw - 16px)) plus
 * max-width: calc(100vw - 16px)) and cap the preferred 240px height the
 * same way (min(240px, calc(100vh - 16px)), then the dvh twin) - the
 * components/context-menu.css treatment the other suite menus follow
 * (WCAG 1.4.10 reflow). Tall/wide geometry is unchanged.
 *
 * Reads the stylesheet, token file and listbox builder as text -
 * scalar assertions only, no DOM and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/suite/plexisum-univer.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const editingJs = read('src/js/suite/apps/plexisum/workspace/editing.js');

/** Declaration block for an exact selector (brace-balanced). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

const menu = blockFor('.plexisum-formula-suggest');
const item = blockFor('.plexisum-formula-suggest-item');

const menuPadPx = pxIn(menu, 'padding');
const borderPx = pxIn(menu, 'border');

// Item vertical padding is the first value of the padding shorthand.
const itemPadMatch = item.match(/padding:\s*([0-9.]+)px\s+([0-9.]+)px\s*;/);
assert.ok(itemPadMatch, 'item padding px values not found');
const itemPadY = Number(itemPadMatch[1]);
assert.equal(Number(itemPadMatch[2]), 8, 'item horizontal padding');

const leading = Number(variables.match(/--leading-normal:\s*([0-9.]+)/)?.[1]);
const textSm = variables.match(/--text-sm:\s*([0-9.]+)rem\s*;/);
assert.ok(textSm, '--text-sm token not found');
const fontPx = Number(textSm[1]) * 16;
assert.match(item, /font-size:\s*var\(--text-sm,\s*12px\)\s*;/,
    'items use --text-sm (12px is only the fallback)');

// Rows actually built: builder caps functions and ranges separately.
assert.ok(
    editingJs.includes("list.className = 'plexisum-formula-suggest'"),
    'builder creates the .plexisum-formula-suggest listbox',
);
const fnSlice = editingJs.match(/functionNames\.slice\(0,\s*(\d+)\)/);
const rangeSlice = editingJs.match(/rangeNames\.slice\(0,\s*(\d+)\)/);
assert.ok(fnSlice, 'function suggestion cap not found in builder');
assert.ok(rangeSlice, 'range suggestion cap not found in builder');
const itemCount = Number(fnSlice[1]) + Number(rangeSlice[1]);

test('non-vacuity: the uncapped listbox floors overflow narrow/short viewports', () => {
    assert.equal(Number(fnSlice[1]), 8, 'builder keeps at most eight functions');
    assert.equal(Number(rangeSlice[1]), 4, 'builder keeps at most four ranges');
    assert.equal(itemCount, 12, 'eight functions plus four ranges');
    assert.equal(fontPx, 14, '--text-sm at the 16px root');
    assert.equal(leading, 1.5, 'inherited line-height token');
    assert.equal(itemPadY, 5, 'item vertical padding');
    assert.equal(menuPadPx, 4, 'listbox padding');
    assert.equal(borderPx, 1, 'listbox border');
    const rowFloor = fontPx * leading + 2 * itemPadY;
    assert.equal(rowFloor, 31);
    const floor = itemCount * rowFloor + 2 * menuPadPx + 2 * borderPx;
    assert.equal(floor, 382, 'twelve rows plus listbox padding and borders');
    assert.ok(floor > 240, 'content floor exceeds the 240px preferred cap (scrollport by design)');
    // Width axis: the old bare 220px floor alone exceeds the 164px a
    // 180px-wide viewport offers between the 8px gutters, and there was
    // no max-width at all to stop a long unbreakable label widening it.
    assert.equal(180 - 16, 164);
    assert.ok(220 > 180 - 16,
        'bare 220px floor exceeds what a 180px viewport offers');
    // Height axis: the old fixed 240px cap alone exceeds the 224px a
    // 240px-tall viewport offers, before the below-the-bar anchor eats more.
    assert.equal(240 - 16, 224);
    assert.ok(240 > 240 - 16,
        'fixed 240px cap exceeds what a 240px viewport offers');
});

test('the listbox width floor is capped to the viewport, not bare', () => {
    assert.match(menu, /position:\s*absolute\s*;/, 'listbox stays absolute-positioned');
    assert.match(menu, /top:\s*100%\s*;/, 'listbox stays anchored under the formula bar');
    assert.match(menu, /left:\s*0\s*;/, 'listbox stays left-anchored in the bar');
    assert.equal(/min-width:\s*220px\s*;/.test(menu), false,
        'no bare min-width floor left to defeat a width cap');
    assert.match(
        menu,
        /min-width:\s*min\(220px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'preferred 220px floor capped to the viewport minus both 8px gutters',
    );
    assert.match(
        menu,
        /max-width:\s*calc\(100vw\s*-\s*16px\)\s*;/,
        'used width capped to the viewport minus both 8px gutters',
    );
});

test('the listbox height is capped to the viewport with its scrollport kept', () => {
    assert.match(
        menu,
        /max-height:\s*min\(240px,\s*calc\(100vh\s*-\s*16px\)\)\s*;/,
        'vh fallback keeps the 240px preference, capped to short viewports',
    );
    assert.match(
        menu,
        /max-height:\s*min\(240px,\s*calc\(100dvh\s*-\s*16px\)\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(
        menu.indexOf('100vh') < menu.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback',
    );
    assert.match(menu, /overflow-y:\s*auto\s*;/,
        'the capped listbox scrolls internally instead of clipping suggestions');
});

test('scalar geometry: the capped listbox fits narrow/short viewports', () => {
    for (const viewportW of [180, 240, 320]) {
        const usedMin = Math.min(220, viewportW - 16);
        assert.ok(usedMin <= viewportW - 16,
            `at ${viewportW}px wide the capped floor fits between the gutters`);
        assert.ok(usedMin < viewportW, 'floor is always narrower than the viewport');
    }
    for (const viewportH of [240, 320, 480]) {
        const cap = Math.min(240, viewportH - 16);
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped height fits between the gutters`);
        assert.ok(cap < viewportH, 'cap is always shorter than the viewport');
    }
    // Tall/wide viewports unaffected: preferences win above the floors.
    assert.equal(Math.min(220, 900 - 16), 220, 'wide viewports keep the 220px floor');
    assert.equal(Math.min(240, 900 - 16), 240, 'tall viewports keep the 240px cap');
});

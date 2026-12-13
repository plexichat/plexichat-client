/**
 * The PlexiSum grid context menu (.plexisum-context-menu) must stay on
 * screen and scroll internally on short viewports.
 *
 * openContextMenu() in editing.js already places the menu with
 * clampContextMenuToViewport(), which clamps left/top against the
 * measured offsetWidth/offsetHeight - but clamping an offset cannot
 * fit a menu that is taller than the viewport itself:
 * clampContextMenuToViewport() floors maxTop at its 8px inset
 * (maxTop = max(inset, viewportH - menuH - inset)), so a menu taller
 * than viewportH - 16px still ran past the bottom fold. The menu
 * class carried no max-height or scrollport at all, and the cell
 * context menu is tall by construction: openCellContextMenu() builds
 * nine items (Cut through Format cells…) at the inherited body line
 * box (--font-size-base/--text-sm 14px at --leading-normal 1.5 = 21px)
 * plus --space-xs (4px) of row padding top and bottom, 2px flex gaps,
 * --space-xs of menu padding and 1px borders - a 287px floor. Between
 * the 8px placement insets a 280px-tall viewport (split window,
 * landscape phone, heavy zoom) offers only 264px, so the last cell
 * actions sat below the fold with nowhere to scroll to.
 *
 * Fix: cap the used width and height to the viewport minus both 8px
 * gutters (vh fallback first, then dvh; the 170px min-width floor
 * capped with min() so it cannot win below a 186px viewport) with
 * overflow-y: auto, matching components/context-menu.css, so the
 * measured size clampContextMenuToViewport() reads is itself capped.
 *
 * Reads the stylesheet, the token file and the placement module as
 * text - scalar assertions only, no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/suite/plexisum.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const editingJs = read('src/js/suite/apps/plexisum/workspace/editing.js');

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

/** Resolve a --space token through var() chains to its px value. */
function spaceTokenPx(name) {
    let current = name;
    for (let hop = 0; hop < 4; hop += 1) {
        const match = variables.match(
            new RegExp(`${current.replace(/-/g, '\\-')}:\\s*([^;]+);`),
        );
        assert.ok(match, `missing token ${current}`);
        const value = match[1].trim();
        const px = value.match(/^([0-9.]+)px$/);
        if (px) return Number(px[1]);
        const ref = value.match(/^var\((--[a-z0-9-]+)\)$/);
        assert.ok(ref, `token ${current} is neither px nor a var() ref: ${value}`);
        current = ref[1];
    }
    assert.fail(`token chain too deep from ${name}`);
}

function tokenPx(name) {
    const match = variables.match(new RegExp(`${name.replace(/-/g, '\\-')}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing token ${name}`);
    return Number(match[1]);
}

function tokenNumber(name) {
    const match = variables.match(new RegExp(`${name.replace(/-/g, '\\-')}:\\s*([0-9.]+)`));
    assert.ok(match, `missing numeric token ${name}`);
    return Number(match[1]);
}

const menu = blockFor(css, '.plexisum-context-menu');
const menuButton = blockFor(css, '.plexisum-context-menu button');

const spaceXs = spaceTokenPx('--space-xs');
const border = pxIn(menu, 'border');
const gapMatch = menu.match(/(?:^|;)\s*gap:\s*([0-9.]+)px\s*;/);
assert.ok(gapMatch, 'menu flex gap not found');
const gap = Number(gapMatch[1]);

const textSmMatch = variables.match(/--text-sm:\s*([0-9.]+)rem/);
assert.ok(textSmMatch, '--text-sm rem token not found');
const textSmPx = Number(textSmMatch[1]) * 16;
const fontBase = tokenPx('--font-size-base');
const leading = tokenNumber('--leading-normal');

// Cell-menu item count, counted from the items array actually built.
const cellMenuAt = editingJs.indexOf('function openCellContextMenu');
assert.ok(cellMenuAt !== -1, 'openCellContextMenu not found in editing.js');
const itemsAt = editingJs.indexOf('const items = [', cellMenuAt);
assert.ok(itemsAt !== -1, 'cell menu items array not found');
const itemsEnd = editingJs.indexOf('\n        ];', itemsAt);
assert.ok(itemsEnd !== -1, 'cell menu items array end not found');
const itemCount = (editingJs.slice(itemsAt, itemsEnd).match(/\{ label:/g) || []).length;

// Placement inset from the clamp helper's default margin.
const clampAt = editingJs.indexOf('export function clampContextMenuToViewport');
assert.ok(clampAt !== -1, 'clampContextMenuToViewport export not found');
const marginMatch = editingJs.slice(clampAt, clampAt + 600).match(/margin = (\d+)\)/);
assert.ok(marginMatch, 'clamp margin default not found');
const margin = Number(marginMatch[1]);

test('non-vacuity: the uncapped cell menu overflows a short viewport', () => {
    assert.equal(itemCount, 9, 'cell context menu item count');
    assert.equal(margin, 8, 'placement inset floors the top at 8px');
    assert.equal(spaceXs, 4, '--space-xs resolves to 4px');
    assert.equal(border, 1, 'menu border');
    assert.equal(gap, 2, 'menu flex gap');
    assert.equal(textSmPx, 14, '--text-sm at the 16px root');
    assert.equal(fontBase, 14, 'body font-size token');
    assert.equal(leading, 1.5, 'body line-height token');
    // Lower bound on the menu height (button font inherits the body
    // line box; reset.css sets `font: inherit` on buttons): 9 rows at
    // 21px line box + 2x4px row padding, 8 gaps, menu vertical padding
    // and borders.
    const rowFloor = textSmPx * leading + 2 * spaceXs;
    assert.equal(rowFloor, 29);
    const floor = itemCount * rowFloor + (itemCount - 1) * gap
        + 2 * spaceXs + 2 * border;
    assert.equal(floor, 287);
    // Between the 8px placement insets a 280px-tall viewport offers
    // 264px; the floored menu does not fit, and with no max-height or
    // overflow there was no scrollport to reach the last actions.
    assert.ok(floor > 280 - 2 * margin,
        'uncapped menu floor 287px exceeds the 264px a 280px viewport offers');
    assert.equal(margin + floor - (280 - margin), 23,
        'the uncapped menu bottom sat 23px past the inset bottom edge');
});

test('the context menu is capped to the viewport on both axes', () => {
    assert.match(menu, /position:\s*fixed\s*;/, 'menu stays fixed-positioned');
    assert.match(
        menu,
        /min-width:\s*min\(170px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'the 170px floor is capped so it cannot win on narrow viewports',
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
    assert.match(menuButton, /padding:\s*var\(--space-xs\)/,
        'row padding is unchanged by the cap');
});

test('placement contract is unchanged and now satisfiable', () => {
    // clampContextMenuToViewport still clamps by measured size; what
    // changed is that the measured height can no longer exceed
    // viewport - 16px.
    assert.match(editingJs, /export function clampContextMenuToViewport\(/);
    assert.match(editingJs, /width:\s*menu\.offsetWidth,\s*height:\s*menu\.offsetHeight/);
    assert.match(editingJs, /width:\s*window\.innerWidth,\s*height:\s*window\.innerHeight/);
    const openAt = editingJs.indexOf('function openContextMenu');
    assert.ok(openAt !== -1, 'openContextMenu not found in editing.js');
    assert.ok(
        editingJs.indexOf('clampContextMenuToViewport(', openAt) > openAt,
        'openContextMenu still places through the clamp helper',
    );
});

test('scalar geometry: capped menus end inside short viewports', () => {
    // Top is floored at the placement inset; bottom = inset + cap.
    for (const viewportH of [240, 280, 320]) {
        const cap = viewportH - 16;
        assert.ok(margin + cap <= viewportH - margin,
            `at ${viewportH}px tall the capped menu bottom lands inside the viewport`);
    }
    // Tall viewport: the cap is viewport-relative, so a 900px-tall
    // window offers 884px - above the floored menu height, i.e. the
    // authored menu height is unchanged there.
    assert.ok(900 - 16 > 287, 'tall viewports are unaffected by the cap');
    // The scrollport that remains at 280px tall still fits most rows:
    // cap 264px minus vertical padding and borders is 254px.
    assert.equal(280 - 16 - 2 * spaceXs - 2 * border, 254);
    assert.ok(280 - 16 - (2 * spaceXs + 2 * border) > 0,
        'menu never collapses to zero height at 280px tall');
    // Below a 186px-wide viewport the capped min-width tracks the
    // gutter cap instead of forcing overflow.
    assert.equal(Math.min(170, 320 - 16), 170);
    assert.equal(Math.min(170, 160 - 16), 144);
});

test('the fix is geometry-only: no colour or type declarations added', () => {
    assert.doesNotMatch(menu, /\bcolor\s*:/, 'no ink declaration added');
    assert.doesNotMatch(menu, /\bfont-size\s*:/, 'no type declaration added');
    assert.match(menu, /background:\s*var\(--bg-elevated\)\s*;/,
        'the authored fill declaration is unchanged');
});

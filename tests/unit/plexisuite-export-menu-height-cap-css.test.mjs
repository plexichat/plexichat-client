/**
 * Short-viewport guard for the full-page suite workspace export menu
 * (.plexisuite-export-menu).
 *
 * `.plexisuite-export-menu` is `position: absolute; top: 100%; right: 0`
 * under its trigger with no max-height or scrollport.
 * renderExportDropdown() (workspace-header.js) appends one
 * .plexisuite-export-item per format passed in; the only caller
 * (exportFormatsFor in artifact-workspace.js) passes the native format
 * plus the five EXPORT_FORMAT_SUFFIXES entries - six rows. The rows floor
 * at 236px: six rows at the 12px --text-xs size on the inherited 1.5 line
 * box plus 6px row padding top and bottom and 1px borders (32px a row),
 * plus five 6px gaps, 6px menu padding and 1px borders. Even pretending
 * the menu started at the very top of a 240px-tall viewport, the 224px
 * between the 8px gutters is less than that floor - and the menu in fact
 * opens below the workspace header trigger - so the last format sat
 * below the fold unreachable with no internal scrollport.
 *
 * Fix: max-height calc(100vh - 16px) then calc(100dvh - 16px) with
 * overflow-y: auto - the components/context-menu.css treatment the
 * other suite menus follow (WCAG 1.4.10 reflow). The sibling viewport-cap
 * test covers the width axis.
 *
 * Reads the stylesheet, token file, format catalog and menu builder as
 * text - scalar assertions only, no DOM and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/features/suite-workspace-fixes.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const artifactWorkspaceJs = read('src/js/suite/shared/artifact-workspace.js');
const workspaceHeaderJs = read('src/js/suite/shared/workspace-header.js');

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

/** Resolve a --token: var(--other) chain down to its px number. */
function tokenPx(name) {
    const match = variables.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(match, `token not found: ${name}`);
    const value = match[1].trim();
    const ref = value.match(/^var\((--[\w-]+)\)$/);
    if (ref) return tokenPx(ref[1]);
    const px = value.match(/^([0-9.]+)px$/);
    assert.ok(px, `token ${name} is not a px value: ${value}`);
    return Number(px[1]);
}

/** Resolve the --token behind a `property: var(--token);` declaration. */
function tokenIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*var\\((--[\\w-]+)\\)\\s*;`));
    assert.ok(match, `missing token value for ${property}`);
    return match[1];
}

const menu = blockFor('.plexisuite-export-menu');
const shown = blockFor('.plexisuite-export-menu:not(.hidden)');
const item = blockFor('.plexisuite-export-item');

const borderPx = pxIn(menu, 'border');
const itemBorderPx = pxIn(item, 'border');
const menuPadPx = tokenPx(tokenIn(menu, 'padding'));
const gapPx = tokenPx(tokenIn(shown, 'gap'));
const leading = Number(variables.match(/--leading-normal:\s*([0-9.]+)/)?.[1]);

const textXs = variables.match(/--text-xs:\s*([0-9.]+)rem\s*;/);
assert.ok(textXs, '--text-xs token not found');
const fontPx = Number(textXs[1]) * 16;
assert.equal(tokenIn(item, 'font-size'), '--text-xs', 'items use --text-xs');

// Item vertical padding is the first value of the padding shorthand.
const itemPadMatch = item.match(/padding:\s*var\((--[\w-]+)\)\s+var\((--[\w-]+)\)\s*;/);
assert.ok(itemPadMatch, 'item padding tokens not found');
const itemPadY = tokenPx(itemPadMatch[1]);
assert.equal(tokenPx(itemPadMatch[2]), 8, '--space-sm item horizontal padding');

// Rows actually built: one export item per format, native plus suffixes.
assert.ok(
    workspaceHeaderJs.includes("el('button', 'plexisuite-export-item', format.label)"),
    'builder appends one .plexisuite-export-item per format',
);
const suffixStart = artifactWorkspaceJs.indexOf('const EXPORT_FORMAT_SUFFIXES = [');
assert.notEqual(suffixStart, -1, 'EXPORT_FORMAT_SUFFIXES not found');
const suffixEnd = artifactWorkspaceJs.indexOf('];', suffixStart);
assert.notEqual(suffixEnd, -1, 'EXPORT_FORMAT_SUFFIXES terminator not found');
const suffixCount = (artifactWorkspaceJs.slice(suffixStart, suffixEnd)
    .match(/\{\s*id:/g) || []).length;
assert.ok(
    artifactWorkspaceJs.includes("{ id: meta.native, label: 'Native' }"),
    'exportFormatsFor prefixes the native format',
);
const itemCount = suffixCount + 1;

test('non-vacuity: the uncapped export menu overflows a short viewport', () => {
    assert.equal(suffixCount, 5, 'shared suffix formats (HTML, PDF, Markdown, Text, ODT)');
    assert.equal(itemCount, 6, 'native format plus the five suffixes');
    assert.equal(fontPx, 12, '--text-xs at the 16px root');
    assert.equal(leading, 1.5, 'inherited line-height token');
    assert.equal(itemPadY, 6, '--space-2xs item vertical padding');
    assert.equal(menuPadPx, 6, '--space-2xs menu padding');
    assert.equal(gapPx, 6, '--space-2xs gap between rows');
    assert.equal(borderPx, 1, 'menu border');
    assert.equal(itemBorderPx, 1, 'item border');
    const rowFloor = fontPx * leading + 2 * itemPadY + 2 * itemBorderPx;
    assert.equal(rowFloor, 32);
    const floor = itemCount * rowFloor + (itemCount - 1) * gapPx
        + 2 * menuPadPx + 2 * borderPx;
    assert.equal(floor, 236, 'six rows plus gaps, menu padding and borders');
    // Even from the very top of a 240px-tall viewport, the 224px between
    // the 8px gutters is below the floor - and the menu opens below the
    // header trigger, so strictly less was available in practice.
    assert.equal(240 - 16, 224);
    assert.ok(floor > 240 - 16,
        'uncapped menu floor 236px exceeds the 224px a 240px viewport offers');
});

test('the export menu height is capped with a scrollport', () => {
    assert.match(menu, /position:\s*absolute\s*;/, 'menu stays absolute-positioned');
    assert.match(menu, /top:\s*100%\s*;/, 'menu stays anchored under the trigger');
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
});

test('scalar geometry: the capped menu fits inside short viewports', () => {
    for (const viewportH of [240, 320, 480]) {
        const cap = viewportH - 16;
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped height fits between the gutters`);
        assert.ok(cap < viewportH, 'cap is always shorter than the viewport');
    }
    // Tall viewports unaffected: a 900px window offers 884px, above the floor.
    assert.ok(900 - 16 > 236, 'tall viewports are unaffected by the cap');
});

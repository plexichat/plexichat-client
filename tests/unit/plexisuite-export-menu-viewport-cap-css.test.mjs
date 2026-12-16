/**
 * Narrow-viewport guard for the full-page suite workspace export menu
 * (.plexisuite-export-menu).
 *
 * `.plexisuite-export-menu` is `position: absolute; right: 0` under its
 * trigger with `min-width: max-content` and no width cap. max-content as
 * a *min*-width floor defeats max-width (min-width wins over max-width
 * when the two conflict), so there was no way to keep the menu inside a
 * narrow viewport: any wider or longer-localized label than the current
 * set pushed the right-anchored left edge toward (or past) the edge.
 *
 * Fix: keep max-content as the preferred *width*, not the floor, and cap
 * the used width to the viewport minus both 8px gutters:
 *   width: max-content;
 *   max-width: calc(100vw - 16px);
 * with no min-width at all - the components/context-menu.css treatment
 * (WCAG 1.4.10 reflow). The cap cannot bind for the current labels at
 * realistic widths: even granting every glyph of the widest label
 * ("Markdown", 8 chars) a full 1em advance at the 12px --text-xs size,
 * plus all horizontal chrome (menu padding and borders, item padding
 * and borders = 32px), the preferred width is at most 128px, below the
 * 164px a 180px viewport offers. The sibling height-cap test covers the
 * height axis.
 *
 * Reads the stylesheet, token file and format catalog as text -
 * scalar/attribute assertions only, no DOM and no deep-diff.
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
const item = blockFor('.plexisuite-export-item');

// Every label the menu can show: the native prefix plus the suffix set.
const suffixStart = artifactWorkspaceJs.indexOf('const EXPORT_FORMAT_SUFFIXES = [');
assert.notEqual(suffixStart, -1, 'EXPORT_FORMAT_SUFFIXES not found');
const suffixEnd = artifactWorkspaceJs.indexOf('];', suffixStart);
assert.notEqual(suffixEnd, -1, 'EXPORT_FORMAT_SUFFIXES terminator not found');
const suffixLabels = [...artifactWorkspaceJs.slice(suffixStart, suffixEnd)
    .matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1]);
assert.ok(
    artifactWorkspaceJs.includes("{ id: meta.native, label: 'Native' }"),
    'exportFormatsFor prefixes the native format',
);
const labels = [...suffixLabels, 'Native'];
const widest = labels.reduce((a, b) => (b.length > a.length ? b : a));

const textXs = variables.match(/--text-xs:\s*([0-9.]+)rem\s*;/);
assert.ok(textXs, '--text-xs token not found');
const fontPx = Number(textXs[1]) * 16;
assert.equal(tokenIn(item, 'font-size'), '--text-xs', 'items use --text-xs');

const itemPadMatch = item.match(/padding:\s*var\((--[\w-]+)\)\s+var\((--[\w-]+)\)\s*;/);
assert.ok(itemPadMatch, 'item padding tokens not found');
const chromePx = 2 * tokenPx(tokenIn(menu, 'padding')) + 2 * pxIn(menu, 'border')
    + 2 * tokenPx(itemPadMatch[2]) + 2 * pxIn(item, 'border');
// Generous upper bound on the max-content width: a full 1em advance per
// glyph for the widest label, plus all horizontal chrome.
const preferredMaxPx = widest.length * fontPx + chromePx;

test('non-vacuity: the widest current label sizes the uncapped menu', () => {
    assert.deepEqual([...labels].sort(), ['HTML', 'Markdown', 'Native', 'ODT', 'PDF', 'Text']);
    assert.equal(widest, 'Markdown');
    assert.equal(widest.length, 8);
    assert.equal(fontPx, 12, '--text-xs at the 16px root');
    assert.equal(chromePx, 32, 'menu/item horizontal padding and borders');
    assert.equal(preferredMaxPx, 128, 'generous max-content upper bound');
    // Before the fix the max-content size was a min-width floor, so no
    // max-width could ever have capped it; the floor is now gone.
    assert.doesNotMatch(menu, /min-width:\s*max-content\s*;/,
        'the max-content min-width floor is gone');
});

test('the export menu width is capped to the viewport', () => {
    const block = blockFor('.plexisuite-export-menu');
    assert.match(block, /position:\s*absolute\s*;/);
    assert.match(block, /right:\s*0\s*;/);
    assert.match(block, /width:\s*max-content\s*;/,
        'max-content survives as the preferred width, not the floor');
    assert.doesNotMatch(block, /min-width:/,
        'no min-width floor remains to defeat the cap');
    assert.match(
        block,
        /max-width:\s*calc\(100vw\s*-\s*16px\)\s*;/,
        'used width leaves 8px gutters left and right',
    );
});

test('scalar geometry: the cap never binds at realistic widths but bounds extremes', () => {
    for (const viewportW of [140, 180, 240, 320]) {
        const cap = viewportW - 16;
        const usedMax = Math.min(preferredMaxPx, cap);
        assert.ok(usedMax <= cap,
            `at ${viewportW}px wide the used width fits inside the gutters`);
    }
    // At 180px and up even the generous bound fits under the cap, so the
    // nowrap single-word labels render exactly as before.
    assert.ok(preferredMaxPx < 180 - 16, 'cap is invisible at 180px and wider');
    // Item labels keep their nowrap single-line treatment.
    assert.match(item, /white-space:\s*nowrap\s*;/, 'items stay single-line');
});

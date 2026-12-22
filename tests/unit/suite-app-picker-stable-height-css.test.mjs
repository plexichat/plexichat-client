/**
 * The suite app picker must stay on screen and scroll internally on
 * short or narrow viewports, instead of growing past the viewport.
 *
 * `.suite-app-picker` is a flex column anchored at `top: 14px`
 * (`position: absolute` under the 100dvh suite frame) but carried no
 * `max-height` and no internal scrollport: its height was purely
 * content-driven. At <=560px the grid collapses to one column, so
 * the six manifest tiles alone are 6 * 58px + 5 * 8px gaps = 388px
 * (36px icon + 20px tile padding + 2px borders per tile), before
 * the head, the optional recents strip, the footer and the picker's
 * own padding. On a short viewport (landscape phone, split window)
 * the picker ran past the bottom edge and the footer links were
 * pushed off screen unreachable — there was nowhere to scroll to.
 *
 * Fix, mirroring the emoji-picker stable-height fix: cap the picker
 * to the space below its anchor (`max-height: calc(100dvh - <top +
 * gutter>px)`, re-capped in the 900px/560px media queries whose
 * anchors differ), clip to its radius, pin head/recents/footer
 * (`flex: none`) and let the tile grid flex the remaining space
 * with `min-height: 0` and its own `overflow-y: auto`.
 *
 * Reads the stylesheet, shell builder and manifest catalog as text -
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
const shellJs = read('src/js/suite/shell.js');
const manifests = read('src/js/suite/registry/app-manifests.js');

/** Declaration block for an exact selector (first rule). */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', match.index + match[0].length - 1);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated CSS block: ${selector}`);
}

/** Body of the @media block for `needle` that also carries `selector`. */
function mediaBlockFor(source, needle, selector) {
    let from = 0;
    for (;;) {
        const at = source.indexOf(`@media ${needle}`, from);
        assert.ok(at >= 0, `missing @media ${needle} block carrying ${selector}`);
        const open = source.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    const body = source.slice(open + 1, i);
                    if (body.includes(selector)) return body;
                    from = i;
                    break;
                }
            }
        }
    }
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

const picker = blockFor(css, '.suite-app-picker');
const head = blockFor(css, '.suite-app-picker-head');
const grid = blockFor(css, '.suite-app-picker-grid');
const footer = blockFor(css, '.suite-app-picker-footer');
const recent = blockFor(css, '.suite-app-picker-recent');
const tile = blockFor(css, '.suite-app-picker-app');
const icon = blockFor(css, '.suite-app-picker-icon');

test('non-vacuity: one-column tile grid alone outgrows a short viewport', () => {
    // shell.js builds head, then grid, then footer as flex children,
    // and inserts the recents strip before the grid when present.
    const headAt = shellJs.indexOf('picker.appendChild(head)');
    const gridAt = shellJs.indexOf('picker.appendChild(grid)');
    const footerAt = shellJs.indexOf('picker.appendChild(footer)');
    assert.ok(headAt >= 0 && gridAt > headAt && footerAt > gridAt,
        'head/grid/footer are picker children in that order');
    assert.match(shellJs, /grid\?\.before\(recent\)/,
        'recents strip sits between head and grid');

    const appCount = [...manifests.matchAll(/^\s+id: '/gm)].length;
    assert.equal(appCount, 6, 'manifest catalog ships six apps');

    // Tile geometry: 36px icon + 2*10px padding + 2*1px borders.
    const tileHeight = pxIn(icon, 'height') + 2 * pxIn(tile, 'padding') + 2;
    assert.equal(tileHeight, 58);
    const narrowGrid = appCount * tileHeight + (appCount - 1) * pxIn(grid, 'gap');
    assert.equal(narrowGrid, 388, 'single-column grid height at <=560px');

    // Before the fix the picker rules carried no cap and no scrollport
    // on the grid, so even the grid + picker padding (32px) exceeded
    // the usable height of a 480px-tall viewport under the 64px anchor
    // (480 - 72 = 408px) before head/footer/recents were counted.
    assert.ok(narrowGrid + 2 * pxIn(picker, 'padding') > 480 - 72,
        'content-driven picker overflowed a short viewport');
});

test('the picker is capped to the space below its anchor at every breakpoint', () => {
    assert.match(picker, /display:\s*flex\s*;/);
    assert.match(picker, /flex-direction:\s*column\s*;/);
    assert.match(picker, /max-height:\s*calc\(100dvh\s*-\s*28px\)\s*;/,
        'base cap leaves the 14px anchor plus a 14px bottom gutter');
    assert.match(picker, /overflow:\s*hidden\s*;/, 'clipped to the picker radius');
    // Anchor geometry and width are untouched (the anchor is logical, so it
    // follows the rail to the right under dir=rtl).
    assert.match(picker, /top:\s*14px\s*;/);
    assert.match(picker, /inset-inline-start:\s*84px\s*;/);
    assert.match(picker, /width:\s*min\(580px,\s*calc\(100vw\s*-\s*100px\)\)\s*;/);
    assert.match(blockFor(css, '.suite-app-picker.hidden'), /display:\s*none\s*;/);

    const at900 = blockFor(mediaBlockFor(css, '(width <= 900px)', '.suite-app-picker'), '.suite-app-picker');
    assert.match(at900, /top:\s*10px\s*;/);
    assert.match(at900, /max-height:\s*calc\(100dvh\s*-\s*20px\)\s*;/,
        '900px cap leaves the 10px anchor plus a 10px bottom gutter');

    const at560 = blockFor(mediaBlockFor(css, '(width <= 560px)', '.suite-app-picker'), '.suite-app-picker');
    assert.match(at560, /top:\s*64px\s*;/);
    assert.match(at560, /max-height:\s*calc\(100dvh\s*-\s*72px\)\s*;/,
        '560px cap leaves the 64px anchor plus an 8px bottom gutter');
});

test('head, recents and footer are pinned while the grid scrolls internally', () => {
    assert.match(head, /flex:\s*none\s*;/, 'title strip must not shrink');
    assert.match(recent, /flex:\s*none\s*;/, 'recents strip must not shrink');
    assert.match(footer, /flex:\s*none\s*;/, 'footer links must stay on screen');
    assert.match(grid, /flex:\s*1\s+1\s+auto\s*;/, 'grid takes the remaining space');
    assert.match(grid, /min-height:\s*0\s*;/, 'grid must be able to shrink below content');
    assert.match(grid, /overflow-y:\s*auto\s*;/, 'grid is the internal scrollport');
    // Grid column layout itself is untouched.
    assert.match(grid, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)\s*;/);
    assert.match(grid, /gap:\s*8px\s*;/);
});

test('scalar geometry: the flexed grid keeps positive scrollable space', () => {
    // Pinned chrome lower bound from authored px only (text line
    // heights excluded, so this understates the pinned cost):
    // picker padding 2*16 + borders 2 + head vertical padding
    // (2 + 14) + footer margin-top 14 + padding-top 12 + border 1.
    const pinnedChrome = 2 * pxIn(picker, 'padding') + 2
        + pxIn(head, 'padding') + 14
        + pxIn(footer, 'margin-top') + pxIn(footer, 'padding') + 1;
    assert.equal(pinnedChrome, 77);

    // 667px-tall viewport at the <=560px anchor: cap 595px.
    const capAt667 = 667 - 72;
    assert.equal(capAt667, 595);
    assert.equal(capAt667 - pinnedChrome, 518,
        'grid scrollport remains large at a standard phone height');

    // 480px-tall viewport: cap 408px, still a usable scrollport.
    const capAt480 = 480 - 72;
    assert.equal(capAt480 - pinnedChrome, 331);
    assert.ok(capAt480 - pinnedChrome > 0, 'grid never collapses to zero height');
});

test('the fix is geometry-only: no colour or type declarations added', () => {
    for (const [name, block] of [['picker', picker], ['head', head], ['grid', grid], ['recent', recent]]) {
        assert.doesNotMatch(block, /\bcolor\s*:/, `${name} gains no ink declaration`);
        assert.doesNotMatch(block, /\bfont-size\s*:/, `${name} gains no type declaration`);
    }
    assert.doesNotMatch(grid, /\bbackground\s*:/, 'grid keeps its transparent surface');
});

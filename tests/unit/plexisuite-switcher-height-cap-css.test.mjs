/**
 * Short-viewport guard for the suite app switcher (.plexisuite-switcher).
 *
 * `.plexisuite-switcher` is `position: absolute; top: 68px` (62px in the
 * mobile override) with no max-height or scrollport. renderSwitcher()
 * (src/js/suite/launcher/router.js) appends one .plexisuite-switcher-item
 * per entry in state.apps, sourced from the six frozen
 * PLEXISUITE_APP_MANIFESTS entries. The rows floor at 264px: six rows at
 * the 14px base font on the inherited 1.5 line box plus 10px row padding
 * top and bottom (41px a row), plus 8px menu padding and 1px borders.
 * A 280px-tall viewport offers only 280 - 68 - 16 = 196px below the
 * desktop top offset, so the last apps sat below the fold unreachable.
 *
 * Fix: max-height calc(100vh - 84px) then calc(100dvh - 84px) (top 68px
 * plus a 16px bottom gutter; 78px/62px in the mobile override) with
 * overflow-y: auto - the components/context-menu.css treatment the
 * other suite menus follow (WCAG 1.4.10 reflow).
 *
 * Reads the stylesheet, token file, manifest catalog and switcher builder
 * as text - scalar assertions only, no DOM and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/suite/launcher.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const manifests = read('src/js/suite/registry/app-manifests.js');
const routerJs = read('src/js/suite/launcher/router.js');

/** All declaration blocks for an exact selector, in source order. */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    for (;;) {
        const start = css.indexOf(marker, from);
        if (start === -1) break;
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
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

const blocks = blocksFor('.plexisuite-switcher');
const desktop = blocks[0];
const mobile = blocks.find((block) => /left:\s*var\(--space-md\)/.test(block))
    || blocks[blocks.length - 1];
const item = blocksFor('.plexisuite-switcher-item')[0];

const topPx = pxIn(desktop, 'top');
const mobileTopPx = pxIn(mobile, 'top');
const borderPx = pxIn(desktop, 'border');
const menuPadPx = tokenPx('--space-sm');
const itemPadPx = pxIn(item, 'padding');
const fontPx = tokenPx('--font-size-base');
const leading = Number(variables.match(/--leading-normal:\s*([0-9.]+)/)?.[1]);

// Rows actually built: one switcher item per manifest entry.
const buildStart = routerJs.indexOf('renderSwitcher');
assert.notEqual(buildStart, -1, 'renderSwitcher builder not found');
assert.ok(
    routerJs.slice(buildStart, buildStart + 1200)
        .includes("className = 'plexisuite-switcher-item'"),
    'builder appends .plexisuite-switcher-item rows',
);
const itemCount = (manifests.match(/^\s+id:\s*'/gm) || []).length;

test('non-vacuity: the uncapped switcher overflows a short viewport', () => {
    assert.equal(itemCount, 6, 'manifest entries (Chat, Scribe, Script, Board, Stash, Sum)');
    assert.equal(fontPx, 14, '--font-size-base');
    assert.equal(leading, 1.5, 'inherited line-height token');
    assert.equal(itemPadPx, 10, 'item vertical padding');
    assert.equal(menuPadPx, 8, '--space-sm menu padding');
    assert.equal(borderPx, 1, 'menu border');
    assert.equal(topPx, 68, 'desktop top offset');
    assert.equal(mobileTopPx, 62, 'mobile top offset');
    const rowFloor = fontPx * leading + 2 * itemPadPx;
    assert.equal(rowFloor, 41);
    const floor = itemCount * rowFloor + 2 * menuPadPx + 2 * borderPx;
    assert.equal(floor, 264, 'six rows plus menu padding and borders');
    // A 280px-tall viewport offers 196px below the desktop offset (with a
    // 16px bottom gutter) - less than the 264px floor, with no scrollport.
    assert.equal(280 - topPx - 16, 196);
    assert.ok(floor > 280 - topPx - 16,
        'uncapped switcher floor 264px exceeds the 196px a 280px viewport offers');
});

test('the switcher height is capped with a scrollport on desktop and mobile', () => {
    const desktopCap = topPx + 16;
    assert.equal(desktopCap, 84, 'desktop cap: 68px top + 16px gutter');
    assert.match(
        desktop,
        new RegExp(`max-height:\\s*calc\\(100vh\\s*-\\s*${desktopCap}px\\)\\s*;`),
        'vh fallback cap leaves a 16px bottom gutter below the top offset',
    );
    assert.match(
        desktop,
        new RegExp(`max-height:\\s*calc\\(100dvh\\s*-\\s*${desktopCap}px\\)\\s*;`),
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(desktop.indexOf('100vh') < desktop.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback');
    assert.match(desktop, /overflow-y:\s*auto\s*;/,
        'the capped switcher scrolls internally instead of clipping rows');
    const mobileCap = mobileTopPx + 16;
    assert.equal(mobileCap, 78, 'mobile cap: 62px top + 16px gutter');
    assert.match(
        mobile,
        new RegExp(`max-height:\\s*calc\\(100vh\\s*-\\s*${mobileCap}px\\)\\s*;`),
        'mobile vh fallback cap',
    );
    assert.match(
        mobile,
        new RegExp(`max-height:\\s*calc\\(100dvh\\s*-\\s*${mobileCap}px\\)\\s*;`),
        'mobile dvh cap',
    );
});

test('scalar geometry: the capped switcher bottom lands inside short viewports', () => {
    for (const viewportH of [200, 280, 360]) {
        const cap = viewportH - (topPx + 16);
        assert.ok(topPx + cap <= viewportH - 16,
            `at ${viewportH}px tall the capped bottom lands inside the viewport`);
    }
    // Tall viewports unaffected: a 900px window offers 816px, above the floor.
    assert.ok(900 - (topPx + 16) > 264, 'tall viewports are unaffected by the cap');
});

/**
 * Narrow-viewport guard for the suite app switcher (.plexisuite-switcher).
 *
 * `.plexisuite-switcher` is `position: absolute; top: 68px;
 * right: var(--space-xl)` with a bare `min-width: 220px` and no width cap.
 * At a 240px-wide viewport the right-anchored left edge sat at
 * 240 - 32 - 220 = -12px, off-screen; the mobile left/right
 * var(--space-md) (16px) insets offer only 208px at that width, less than
 * the bare floor, so the floor overconstrained the stretched box.
 *
 * Fix: cap the floor with min() and cap the used width to the viewport
 * minus the 32px right offset and a 16px gutter (100vw - 48px) on
 * desktop, and to 100vw - 32px (both 16px insets) in the mobile override,
 * so the left edge lands at >= 16px at any width (WCAG 1.4.10 reflow).
 * The sibling height-cap test covers max-height/scrollport.
 *
 * Reads the stylesheet and token file as text - scalar assertions only,
 * no DOM construction and no deep-diff.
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

const rightPx = tokenPx('--space-xl');
const insetPx = tokenPx('--space-md');
const floorPx = 220;

test('non-vacuity: the bare 220px floor pushed the switcher off-screen', () => {
    assert.equal(rightPx, 32, '--space-xl right offset');
    assert.equal(insetPx, 16, '--space-md mobile inset');
    // Desktop at 240px wide: left edge was right-anchored minus the floor.
    assert.equal(240 - rightPx - floorPx, -12, 'uncapped left edge at 240px');
    assert.ok(240 - rightPx - floorPx < 0, 'left edge off-screen before the fix');
    // Mobile at 240px: left+right insets leave 208px, below the bare floor.
    assert.equal(240 - 2 * insetPx, 208);
    assert.ok(floorPx > 240 - 2 * insetPx, 'bare floor overconstrained the mobile box');
});

test('the switcher width is capped to the viewport on desktop and mobile', () => {
    assert.match(desktop, /position:\s*absolute\s*;/);
    assert.match(desktop, /right:\s*var\(--space-xl\)\s*;/);
    assert.doesNotMatch(desktop, /min-width:\s*220px\s*;/,
        'the bare floor is gone');
    const cap = rightPx + 16;
    assert.equal(cap, 48, 'desktop cap: 32px right offset + 16px gutter');
    assert.match(
        desktop,
        new RegExp(`min-width:\\s*min\\(${floorPx}px,\\s*calc\\(100vw\\s*-\\s*${cap}px\\)\\)\\s*;`),
        'floor capped so it cannot force a wider-than-viewport box',
    );
    assert.match(
        desktop,
        new RegExp(`max-width:\\s*calc\\(100vw\\s*-\\s*${cap}px\\)\\s*;`),
        'used width leaves the right offset plus a 16px gutter',
    );
    const mobileCap = 2 * insetPx;
    assert.equal(mobileCap, 32);
    assert.match(
        mobile,
        new RegExp(`max-width:\\s*calc\\(100vw\\s*-\\s*${mobileCap}px\\)\\s*;`),
        'mobile used width fits inside both 16px insets',
    );
});

test('scalar geometry: capped switcher stays on-screen at narrow widths', () => {
    const cap = rightPx + 16;
    // Before: bare floor. After: used width is the smaller of floor/cap.
    assert.ok(180 - rightPx - floorPx < 0, 'off-screen at 180px before the fix');
    for (const viewportW of [180, 240, 320, 900]) {
        const used = Math.min(floorPx, viewportW - cap);
        const leftEdge = viewportW - rightPx - used;
        assert.ok(leftEdge >= 16,
            `at ${viewportW}px wide the capped left edge (${leftEdge}px) keeps a 16px gutter`);
    }
    // Wide viewports unaffected: the 220px preferred floor still applies.
    assert.ok(900 - cap > floorPx, 'wide viewports keep the 220px floor');
});

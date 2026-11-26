/**
 * Windows High Contrast / `forced-colors: active` menu separator regression.
 *
 * `.context-menu-separator` is a 1px-tall divider whose only visual is
 * `background: var(--border)` - it has no `border` of its own. In forced-colors
 * mode the UA overrides author backgrounds to the system Canvas colour, which
 * is also what the menu panel becomes, so the divider collapses to the same
 * colour as its surroundings and disappears, merging adjacent menu groups.
 * context-menu.css now restores the line with the CanvasText system colour
 * inside a forced-colors block, leaving the normal theme untouched.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/context-menu.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block in context-menu.css');
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

test('normal-theme separator is a background-only 1px divider', () => {
    const rule = ruleFor(css, '.context-menu-separator');
    assert.equal(/height:\s*1px\s*;/.test(rule), true);
    assert.equal(/background:\s*var\(--border\)\s*;/.test(rule), true,
        'the divider relies on a subtle author background token');
    assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(rule), false,
        'there is no real border to survive forced-colors in the normal rule');
});

test('forced-colors restores the separator boundary with a system colour', () => {
    const block = forcedColorsBlock(css);
    assert.equal(/\.context-menu-separator\s*\{/.test(block), true);
    assert.equal(/background:\s*CanvasText\s*;/.test(block), true,
        'a system colour must redraw the 1px line once author backgrounds are collapsed');
    assert.equal(block.includes('var(--border)'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is not altered by the forced-colors rule', () => {
    const separatorIndex = css.indexOf('.context-menu-separator {');
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    assert.equal(mediaIndex > separatorIndex, true,
        'the forced-colors block must come after the base rule');
    assert.equal(
        /background:\s*var\(--border\)\s*;/.test(ruleFor(css, '.context-menu-separator')),
        true,
        'the base divider still uses its original theme token',
    );
});

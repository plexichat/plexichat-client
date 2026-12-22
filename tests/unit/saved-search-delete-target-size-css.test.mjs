/**
 * WCAG 2.5.8 Target Size (Minimum) regression for the saved-search delete
 * control.
 *
 * `.saved-search-delete` is the icon-only "x" button on every saved-search
 * chip in the message search modal. It is sized only by `padding: 0 8px` and
 * its 12px `&times;` glyph, so its box is roughly 24px wide but only as tall
 * as the row (~22px): below the 24x24 CSS-px minimum. It cannot claim the
 * spacing exception either: it is flush against `.saved-search-run` inside
 * the same `.saved-search-item` flex row (no gap), so a 24px circle centred
 * on the delete control reaches into the neighbouring run target.
 *
 * The fix grows only the hit box with the existing 24px `--space-6` token.
 * The transparent fill, the divider border, muted ink, the 12px glyph and
 * the 0/8px padding rhythm are unchanged, so the resting appearance of the
 * chip is identical.
 *
 * Tests inspect the stylesheet and the chip builder as text only
 * (scalar/boolean, no DOM and no deep-diff of any rendered structure).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/saved-searches.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const searchJs = readFileSync(
    new URL('../../src/js/modules/messages/message-ui-search.js', import.meta.url),
    'utf8',
);

const DELETE = '.search-modal-content .saved-search-delete';

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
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

/** Declared length in px for one property, following a var() token if present. */
function declaredPx(block, property) {
    const match = new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`).exec(block);
    if (!match) return null;
    const raw = match[1].trim();
    const token = raw.match(/^var\((--[\w-]+)\)$/);
    if (token) {
        const tm = new RegExp(`${token[1]}:\\s*([\\d.]+)px\\s*;`).exec(tokens);
        return tm ? Number(tm[1]) : null;
    }
    const literal = raw.match(/^([\d.]+)px$/);
    return literal ? Number(literal[1]) : null;
}

const deleteRule = ruleFor(css, DELETE);

test('the 24px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('the saved-search delete control meets the 24x24 target-size floor', () => {
    const width = declaredPx(deleteRule, 'min-width');
    const height = declaredPx(deleteRule, 'min-height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px target width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px target height, got ${height}`);
    assert.match(deleteRule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(deleteRule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
});

test('the fix does not restyle the delete control', () => {
    assert.match(deleteRule, /padding:\s*0 8px\s*;/, 'padding rhythm unchanged');
    assert.match(deleteRule, /border:\s*none\s*;/, 'borderless chrome unchanged');
    assert.match(deleteRule, /border-left:\s*1px solid var\(--border\)\s*;/,
        'divider against the run target unchanged');
    assert.match(deleteRule, /background:\s*transparent\s*;/, 'fill unchanged');
    assert.match(deleteRule, /color:\s*var\(--text-muted\)\s*;/, 'ink unchanged');
    assert.match(deleteRule, /font-size:\s*var\(--text-xs\)\s*;/, 'glyph size unchanged');
    assert.match(deleteRule, /cursor:\s*pointer\s*;/, 'stays a pointer target');
});

test('the chip keeps the run target and flush layout that motivate the fix', () => {
    const itemRule = ruleFor(css, '.search-modal-content .saved-search-item');
    assert.match(itemRule, /display:\s*inline-flex\s*;/, 'chip stays a flex row');
    assert.match(itemRule, /align-items:\s*stretch\s*;/, 'delete control fills the row height');
    const gap = /(?:^|[;\s])gap:\s*([^;]+);/.exec(itemRule);
    assert.equal(gap === null || /^0(?:px)?$/.test(gap[1].trim()), true,
        'chip stays flush: no positive gap between run and delete');
});

test('the delete control still renders the same multiplication-sign glyph', () => {
    assert.match(searchJs, /class="saved-search-delete"[^>]*>&times;<\/button>/,
        'the visible icon must stay the &times; glyph');
});

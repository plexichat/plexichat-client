/**
 * WCAG 2.5.8 Target Size (Minimum) regression for `.modal-close`.
 *
 * The Join dialogs (src/js/join.js) render their header dismiss control as a
 * bare `<button class="modal-close">&times;</button>`, and no stylesheet in
 * the committed tree sized it. After the global button reset (no padding, no
 * border, `font: inherit`) the target was only the '×' glyph at the 14px body
 * font with the inherited 1.5 line height -- roughly 8x21 CSS px. It is an
 * icon-only pointer target with no text label and no adjacent target whose
 * spacing could satisfy the spacing exception, so it now carries a
 * `min-width`/`min-height` mapped to the existing 24px `--space-6` token and
 * centres the glyph. Ink, fill and borderless chrome are untouched.
 *
 * Tests inspect the stylesheets as text only (scalar/boolean, no DOM and no
 * deep-diff of any rendered structure).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const buttonsCss = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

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

const modalCloseRule = ruleFor(buttonsCss, '.modal-close');

test('the 24px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('modal close meets the 24x24 target-size floor', () => {
    const width = declaredPx(modalCloseRule, 'min-width');
    const height = declaredPx(modalCloseRule, 'min-height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px min-width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px min-height, got ${height}`);
    assert.match(modalCloseRule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(modalCloseRule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
});

test('the enlarged hit box keeps the glyph centred', () => {
    assert.match(modalCloseRule, /display:\s*inline-flex\s*;/);
    assert.match(modalCloseRule, /align-items:\s*center\s*;/);
    assert.match(modalCloseRule, /justify-content:\s*center\s*;/);
});

test('the fix does not restyle the close control', () => {
    for (const property of ['background', 'border', 'color', 'font-size', 'line-height', 'padding']) {
        assert.equal(
            new RegExp(`(?:^|[;\\s])${property}\\s*:`).test(modalCloseRule),
            false,
            `${property} must stay untouched by the target-size rule`,
        );
    }
});

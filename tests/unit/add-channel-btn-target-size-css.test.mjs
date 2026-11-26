/**
 * WCAG 2.5.8 Target Size (Minimum) regression for the channel-list
 * "Create Channel" icon-only button (`.add-channel-btn`).
 *
 * The button is rendered in every server's channel header (and in the server
 * list) by src/js/modules/servers/channels.js and parts/server-list.js. Its
 * author box was `width: 18px; height: 18px` around a 14x14 Phosphor glyph:
 * an 18x18 CSS-px pointer target, below the 24x24 minimum. The control has no
 * text label to grow the target and the surrounding category row is not itself
 * a pointer target, so the spacing exception cannot be relied on.
 *
 * The fix only raises the invisible hit box with `min-width`/`min-height`
 * mapped to the existing `--space-6` (24px) token. The transparent fill,
 * borderless chrome, muted ink and 14x14 glyph are left untouched, so the
 * normal/loaded appearance does not change.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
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

/** Declared length in px for one property, following the --space-6 token. */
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

const selector = '.add-channel-btn';
const rule = ruleFor(css, selector);
const glyph = ruleFor(css, `${selector} svg`);

// Effective target = min-size when present, else the fixed size.
const targetWidth = declaredPx(rule, 'min-width') ?? declaredPx(rule, 'width');
const targetHeight = declaredPx(rule, 'min-height') ?? declaredPx(rule, 'height');

test('the 24px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('create-channel icon button meets the 24x24 target-size floor', () => {
    assert.equal(targetWidth !== null && targetWidth >= 24, true,
        `expected at least 24px target width, got ${targetWidth}`);
    assert.equal(targetHeight !== null && targetHeight >= 24, true,
        `expected at least 24px target height, got ${targetHeight}`);
    assert.match(rule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(rule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
    assert.equal(/width:\s*18px\s*;/.test(rule), false,
        'the undersized fixed 18px width must be gone');
    assert.equal(/height:\s*18px\s*;/.test(rule), false,
        'the undersized fixed 18px height must be gone');
});

test('the fix does not restyle the normal button or its glyph', () => {
    assert.match(rule, /background:\s*transparent\s*;/, 'fill is unchanged');
    assert.match(rule, /border:\s*none\s*;/, 'borderless chrome is unchanged');
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/, 'muted ink is unchanged');
    assert.equal(/padding\s*:/.test(rule), false,
        'no padding was added; the hit box grows via min-size only');
    assert.equal(declaredPx(glyph, 'width'), 14, 'glyph width unchanged');
    assert.equal(declaredPx(glyph, 'height'), 14, 'glyph height unchanged');
});

/**
 * WCAG 2.5.8 Target Size (Minimum) regression for the channel-shortcut
 * remove control.
 *
 * `.channel-shortcut-remove` is the icon-only "x" button on every row of the
 * channel-shortcuts sidebar section. It was sized only by its content and
 * `padding: 2px 4px`: a ~14px Phosphor glyph plus 8px of inline padding, so
 * roughly 22px wide, below the 24x24 CSS-px minimum. It cannot claim the
 * spacing exception either: the row it sits in is itself a `role="button"`
 * pointer target that surrounds the remove control, so a 24px circle centred
 * on the remove button always intersects the row target.
 *
 * The fix grows only the invisible hit box with the existing 24px
 * `--space-6` token. The transparent fill, borderless chrome, muted ink and
 * the 2px/4px padding rhythm are unchanged, so the resting appearance of the
 * row is identical.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean, no DOM and no
 * deep-diff of any rendered structure).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/channel-bookmarks.css', import.meta.url),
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

const removeRule = ruleFor(css, '.channel-shortcut-remove');

test('the 24px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('the shortcut remove control meets the 24x24 target-size floor', () => {
    const width = declaredPx(removeRule, 'min-width');
    const height = declaredPx(removeRule, 'min-height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px target width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px target height, got ${height}`);
    assert.match(removeRule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(removeRule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
});

test('the fix does not restyle the remove control', () => {
    assert.match(removeRule, /padding:\s*2px 4px\s*;/, 'padding rhythm unchanged');
    assert.match(removeRule, /border:\s*0\s*;/, 'borderless chrome unchanged');
    assert.match(removeRule, /background:\s*transparent\s*;/, 'fill unchanged');
    assert.match(removeRule, /color:\s*var\(--text-muted\)\s*;/, 'ink unchanged');
    assert.match(removeRule, /border-radius:\s*var\(--radius-sm\)\s*;/, 'shape unchanged');
    assert.match(removeRule, /display:\s*inline-flex\s*;/, 'glyph stays centred');
    assert.match(removeRule, /align-items:\s*center\s*;/, 'glyph stays centred');
    assert.match(removeRule, /justify-content:\s*center\s*;/, 'glyph stays centred');
});

test('the row keeps its own pointer target and reveal behaviour', () => {
    const itemRule = ruleFor(css, '.channel-shortcut-item');
    assert.match(itemRule, /cursor:\s*pointer\s*;/, 'row stays a pointer target');
    assert.match(css, /\.channel-shortcut-item:hover \.channel-shortcut-remove,/,
        'hover reveal unchanged');
});

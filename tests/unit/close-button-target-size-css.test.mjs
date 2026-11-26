/**
 * WCAG 2.5.8 Target Size (Minimum) regression for the two CSS-only close
 * controls that ship below the 24x24 CSS-px floor:
 *
 *   - `.pcx-toast-close` was `width: 22px; height: 22px` around a CSS 'x'.
 *   - `.pcx-dialog-close` was a bare 20px glyph (`--text-xl`, line-height 1)
 *     with no padding at all.
 *
 * Both are icon-only pointer targets with no text label to grow the box and
 * no adjacent target whose spacing could satisfy the spacing exception, so
 * each now carries a `min-width`/`min-height` mapped to the existing 24px
 * `--space-6` token. The transparent fill, borderless chrome, ink and glyph
 * are untouched — only the invisible hit box grows.
 *
 * Tests inspect the stylesheets as text only (scalar/boolean, no DOM and no
 * deep-diff of any rendered structure).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const toastCss = readFileSync(
    new URL('../../src/css/components/toast.css', import.meta.url),
    'utf8',
);
const dialogCss = readFileSync(
    new URL('../../src/css/components/modals.css', import.meta.url),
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

const toastRule = ruleFor(toastCss, '.pcx-toast-close');
const dialogRule = ruleFor(dialogCss, '.pcx-dialog-close');

test('the 24px spacing token exists so both fixes can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('toast close meets the 24x24 target-size floor', () => {
    const width = declaredPx(toastRule, 'min-width') ?? declaredPx(toastRule, 'width');
    const height = declaredPx(toastRule, 'min-height') ?? declaredPx(toastRule, 'height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px target width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px target height, got ${height}`);
    assert.match(toastRule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(toastRule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
    assert.equal(/width:\s*22px\s*;/.test(toastRule), false,
        'the undersized fixed 22px width must be gone');
    assert.equal(/height:\s*22px\s*;/.test(toastRule), false,
        'the undersized fixed 22px height must be gone');
});

test('dialog close meets the 24x24 target-size floor', () => {
    const width = declaredPx(dialogRule, 'min-width');
    const height = declaredPx(dialogRule, 'min-height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px min-width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px min-height, got ${height}`);
    assert.match(dialogRule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(dialogRule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
});

test('the fixes do not restyle the close controls or their glyphs', () => {
    assert.match(toastRule, /padding:\s*0\s*;/, 'toast padding unchanged');
    assert.match(toastRule, /border:\s*0\s*;/, 'toast borderless chrome unchanged');
    assert.match(toastRule, /background:\s*transparent\s*;/, 'toast fill unchanged');
    assert.match(toastRule, /color:\s*inherit\s*;/, 'toast ink unchanged');
    assert.match(toastRule, /font-size:\s*1\.1em\s*;/, 'toast glyph size unchanged');
    assert.match(toastRule, /line-height:\s*1\s*;/, 'toast line-height unchanged');
    assert.match(toastCss, /\.pcx-toast-close::before\s*\{\s*content:\s*'\\00d7'\s*;/,
        'CSS-only glyph unchanged');

    assert.match(dialogRule, /border:\s*0\s*;/, 'dialog borderless chrome unchanged');
    assert.match(dialogRule, /background:\s*transparent\s*;/, 'dialog fill unchanged');
    assert.match(dialogRule, /color:\s*var\(--text-muted\)\s*;/, 'dialog ink unchanged');
    assert.match(dialogRule, /font-size:\s*var\(--text-xl\)\s*;/, 'dialog glyph size unchanged');
    assert.match(dialogRule, /line-height:\s*1\s*;/, 'dialog line-height unchanged');
});


// Message reply/edit cancel controls (the other undersized icon-only close
// buttons) live in messages.css; the later file wins over main-content.css.
const messageCss = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const cancelRule = ruleFor(messageCss, '.cancel-reply, .cancel-edit');

test('message cancel close buttons meet the 24x24 target-size floor', () => {
    const width = declaredPx(cancelRule, 'min-width');
    const height = declaredPx(cancelRule, 'min-height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px min-width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px min-height, got ${height}`);
    assert.match(cancelRule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(cancelRule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
    assert.match(cancelRule, /display:\s*inline-flex\s*;/, 'glyph stays centred');
    assert.match(cancelRule, /align-items:\s*center\s*;/, 'glyph stays centred');
    assert.match(cancelRule, /justify-content:\s*center\s*;/, 'glyph stays centred');
});

test('the message cancel fixes do not restyle the buttons', () => {
    assert.match(cancelRule, /padding:\s*0\s+4px\s*;/, 'padding unchanged');
    assert.match(cancelRule, /background:\s*transparent\s*;/, 'fill unchanged');
    assert.match(cancelRule, /border:\s*none\s*;/, 'borderless chrome unchanged');
    assert.match(cancelRule, /color:\s*var\(--text-muted\)\s*;/, 'ink unchanged');
    assert.match(cancelRule, /font-size:\s*var\(--text-lg\)\s*;/, 'glyph size unchanged');
});

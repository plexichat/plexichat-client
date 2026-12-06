/**
 * Icon glyph sizing regression for the global `.icon-btn` SVG.
 *
 * `.icon-btn svg` sized its glyph with a hard-coded `width: 20px;
 * height: 20px` pair. src/css/base/variables.css already defines
 * `--space-5: 20px`, so the literal pair is replaced by that token with no
 * change to the computed size, keeping icon geometry tied to the spacing
 * scale. Reads the stylesheet as text only: string/scalar assertions, no DOM.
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

/** Length in px for a property: a px literal or a --space-* px token. */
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

const glyph = ruleFor(css, '.icon-btn svg');

test('the 20px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-5:\s*20px\s*;/.test(tokens), true,
        '--space-5 must remain the existing 20px spacing token');
});

test('icon button glyph is sized with the --space-5 token', () => {
    assert.match(glyph, /width:\s*var\(--space-5\)\s*;/,
        'width should reuse the existing --space-5 token');
    assert.match(glyph, /height:\s*var\(--space-5\)\s*;/,
        'height should reuse the existing --space-5 token');
    assert.equal(/width:\s*20px\s*;/.test(glyph), false,
        'the hard-coded 20px width must be gone');
    assert.equal(/height:\s*20px\s*;/.test(glyph), false,
        'the hard-coded 20px height must be gone');
});

test('computed glyph size is unchanged at 20px', () => {
    assert.equal(declaredPx(glyph, 'width'), 20, 'glyph width computes to 20px');
    assert.equal(declaredPx(glyph, 'height'), 20, 'glyph height computes to 20px');
});

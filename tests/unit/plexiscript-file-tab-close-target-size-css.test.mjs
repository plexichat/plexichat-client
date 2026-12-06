/**
 * WCAG 2.5.8 Target Size (Minimum) regression for the PlexiScript file-tab
 * close button (`.plexiscript-file-tab-close`).
 *
 * src/js/plexiscript/project-files.js renders it as an icon-only <button>
 * with a 14px "x" glyph, 2px side padding and no explicit size: an ~18x14
 * CSS-px pointer target. Its invisible hit box now uses the 24px --space-6
 * token -- the same min-width/min-height pattern already committed for
 * .add-channel-btn, .pcx-toast-close, .pcx-dialog-close and .cancel-reply.
 * Transparent fill, borderless chrome, inherited ink, glyph size, padding
 * and hover styling are unchanged.
 *
 * Tests inspect the stylesheets as text only (scalar/boolean, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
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

const rule = ruleFor(css, '.plexiscript-file-tab-close');
const hover = ruleFor(css, '.plexiscript-file-tab-close:hover');

test('the 24px spacing token exists so the fix can reuse it', () => {
    assert.equal(/--space-6:\s*24px\s*;/.test(tokens), true,
        '--space-6 must remain the existing 24px spacing token');
});

test('file-tab close button meets the 24x24 target-size floor', () => {
    const width = declaredPx(rule, 'min-width') ?? declaredPx(rule, 'width');
    const height = declaredPx(rule, 'min-height') ?? declaredPx(rule, 'height');
    assert.equal(width !== null && width >= 24, true,
        `expected at least 24px target width, got ${width}`);
    assert.equal(height !== null && height >= 24, true,
        `expected at least 24px target height, got ${height}`);
    assert.match(rule, /min-width:\s*var\(--space-6\)\s*;/,
        'min-width should reuse the existing --space-6 token');
    assert.match(rule, /min-height:\s*var\(--space-6\)\s*;/,
        'min-height should reuse the existing --space-6 token');
    assert.match(rule, /display:\s*inline-flex\s*;/, 'glyph stays centred');
    assert.match(rule, /align-items:\s*center\s*;/, 'glyph stays centred');
    assert.match(rule, /justify-content:\s*center\s*;/, 'glyph stays centred');
});

test('the fix does not restyle the close control or its glyph', () => {
    assert.match(rule, /appearance:\s*none\s*;/, 'native chrome unchanged');
    assert.match(rule, /border:\s*0\s*;/, 'borderless chrome unchanged');
    assert.match(rule, /background:\s*transparent\s*;/, 'fill unchanged');
    assert.match(rule, /color:\s*inherit\s*;/, 'ink unchanged');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'glyph size unchanged');
    assert.match(rule, /line-height:\s*1\s*;/, 'line-height unchanged');
    assert.match(rule, /padding:\s*0 2px\s*;/, 'padding unchanged');
    assert.match(rule, /cursor:\s*pointer\s*;/, 'cursor unchanged');
    assert.match(rule, /opacity:\s*0\.6\s*;/, 'resting opacity unchanged');
    assert.match(hover, /opacity:\s*1\s*;/, 'hover opacity unchanged');
    assert.match(hover, /color:\s*var\(--error\)\s*;/, 'hover ink unchanged');
});

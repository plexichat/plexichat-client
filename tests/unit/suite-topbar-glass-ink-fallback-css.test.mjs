/**
 * suite-topbar glass ink fallback — scalar CSS-text assertions only.
 *
 * The sticky suite topbar paints token ink (its h1 and the --color-text-muted
 * eyebrow) over `background: color-mix(in srgb, var(--bg-secondary) 88%,
 * transparent)` plus `backdrop-filter: blur(16px)`. With an 88% wash there is
 * no stable opaque surface: in the light theme (--bg-secondary: oklch(100% 0
 * 0deg), --text-muted: oklch(45% 0 0deg)) any content bleeding through the
 * 12% transparency, or a browser that drops the blur, can push the muted ink
 * under its contrast target. An opaque token-backed fill declared before the
 * glass keeps the ink legible while the glass still wins where supported.
 * No happy-dom DOM diff; only string/scalar checks on committed CSS text.
 * Marker: suite-topbar-glass-ink-fallback.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Brace-balanced declaration body for an exact selector prelude. */
function ruleBody(source, selector) {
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

test('topbar is a blurred translucent surface carrying theme ink', () => {
    const body = ruleBody(css, '.suite-topbar');
    assert.equal(/backdrop-filter:\s*blur\(16px\)\s*;/.test(body), true,
        'the glass blur must be preserved');
    assert.equal(/background:\s*color-mix\(in srgb,\s*var\(--bg-secondary\)\s+88%,\s*transparent\)\s*;/.test(body), true,
        'the 88% token-backed wash must be preserved');

    // Non-vacuity: the surface really carries token ink, not just decoration.
    const eyebrow = ruleBody(css, '.suite-topbar-eyebrow');
    assert.equal(/color:\s*var\(--color-text-muted,\s*var\(--text-muted\)\)\s*;/.test(eyebrow), true,
        'the sticky bar carries muted token ink that needs a stable surface');
});

test('opaque token fallback precedes the glass declaration', () => {
    const body = ruleBody(css, '.suite-topbar');
    const fallbackAt = body.indexOf('background: var(--bg-secondary);');
    const glassAt = body.indexOf('background: color-mix(');
    assert.notEqual(fallbackAt, -1, 'missing opaque token-backed fallback');
    assert.notEqual(glassAt, -1, 'missing glass declaration');
    assert.equal(fallbackAt < glassAt, true,
        'opaque fallback must come first so the glass wins where supported');
    assert.equal(glassAt - fallbackAt < 90, true,
        'fallback must stay adjacent to the glass declaration');
    assert.equal(/--bg-secondary:/.test(variables), true,
        'the fallback must reference a real design token');
    const snippet = body.slice(fallbackAt, glassAt);
    assert.doesNotMatch(snippet, /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/,
        'the fallback must not introduce a hard-coded colour literal');
    assert.doesNotMatch(snippet, /transparent/,
        'the fallback itself must be opaque');
});

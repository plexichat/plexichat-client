/**
 * suite-rail surface fallback — scalar CSS-text assertions only.
 *
 * `.suite-rail` is the app's primary navigation surface and paints token ink
 * and controls over `background: color-mix(in srgb, var(--bg-secondary) 92%,
 * transparent)`. With no opaque fill, browsers that drop color-mix fall back
 * to inherited/transparent values, leaving that ink on an unstable surface.
 * An opaque token-backed fill declared before the glass keeps the surface
 * defined while the glass still wins where supported (modern appearance is
 * unchanged). No happy-dom DOM diff; only string/scalar checks on CSS text.
 * Marker: suite-rail-surface-fallback.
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

test('suite rail keeps its token-backed translucent surface', () => {
    const body = ruleBody(css, '.suite-rail');
    assert.equal(
        /background:\s*color-mix\(in srgb,\s*var\(--bg-secondary\)\s+92%,\s*transparent\)\s*;/.test(body),
        true,
        'the 92% token-backed glass wash must be preserved',
    );
});

test('opaque token fallback precedes the rail glass declaration', () => {
    const body = ruleBody(css, '.suite-rail');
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

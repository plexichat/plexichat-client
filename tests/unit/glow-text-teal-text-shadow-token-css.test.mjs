/**
 * Theme-aware ink for the glow text utility (WCAG 1.4.3 contrast).
 *
 * .glow-text-teal in utilities/effects.css pinned its text-shadow to a
 * theme-blind rgb(0, 255, 198, 0.3) while .error-code in helpers.css already
 * documents the token-backed form: 30% var(--accent) mixed with transparent.
 * The glow now tracks each theme accent at the same blur and alpha, so text
 * that relies on the glow keeps its contrast treatment across all themes.
 *
 * Scalar string/attribute assertions only - no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const effectsCss = readFileSync(new URL('../../src/css/utilities/effects.css', import.meta.url), 'utf8');
const helpersCss = readFileSync(new URL('../../src/css/utilities/helpers.css', import.meta.url), 'utf8');
const tokensCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (brace-balanced, comments stripped). */
function ruleFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(selector + ' {');
    assert.notEqual(at, -1, 'missing CSS rule: ' + selector);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail('unbalanced CSS block for: ' + selector);
}

const GLOW = ruleFor(effectsCss, '.glow-text-teal');

test('glow text shadow keeps its geometry and alpha but follows the accent token', () => {
    assert.match(GLOW,
        /text-shadow:\s*0 0 20px color-mix\(\s*in srgb,\s*var\(--accent\)\s+30%,\s*transparent\s*\)\s*;/,
        'glow must use the theme accent at the original 20px blur / 30% alpha');
    assert.equal(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i.test(GLOW), false,
        'the text glow must not pin a theme-blind colour literal');
    assert.equal((GLOW.match(/text-shadow\s*:/g) || []).length, 1,
        'preserve exactly one text-shadow layer');
});

test('the token expression matches the established error-code ink glow', () => {
    const errorCode = ruleFor(helpersCss, '.error-code');
    // Both use the documented token-backed glow; .error-code glows with the
    // deeper link-ink token because its light-theme contrast needs it.
    assert.match(errorCode,
        /text-shadow:\s*0 0 20px color-mix\(\s*in srgb,\s*var\(--accent-ink\)\s+30%,\s*transparent\s*\)\s*;/,
        'reuse the documented token-backed text-shadow form');
});

test('--accent is a real design token declared across themes', () => {
    assert.match(tokensCss, /--accent\s*:/,
        '--accent must be declared by the palette');
    assert.ok((tokensCss.match(/--accent\s*:/g) || []).length >= 2,
        '--accent must be declared in more than one theme');
});

test('neighbouring decorative glow rules are untouched', () => {
    assert.match(ruleFor(effectsCss, '.glow-teal'),
        /box-shadow:\s*0 0 20px rgb\(0, 255, 198, 0\.15\),\s*0 0 60px rgb\(0, 255, 198, 0\.05\)\s*;/);
    assert.match(ruleFor(effectsCss, '.glow-violet'),
        /box-shadow:\s*0 0 20px rgb\(139, 92, 246, 0\.15\),\s*0 0 60px rgb\(139, 92, 246, 0\.05\)\s*;/);
});

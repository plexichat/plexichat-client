/**
 * Regression: the PlexiScript IntelliSense tooltips (hover docs, signature
 * help and the completion popup) are mounted by intellisense-ux.js as
 * `plexiscript-overlay plexiscript-ux-*` elements appended to <body>, and
 * carry no ink rule of their own (there is no `.ps-ux-*` rule anywhere in
 * the cascade). They therefore inherited `.plexiscript-overlay`'s colour,
 * which was `var(--border)` -- a separator token a few lightness points
 * from the overlay's `--bg-secondary` surface in every theme, putting
 * tooltip text at roughly 1.2-1.5:1. The overlay ink is now the themed
 * page ink, as on the runpanel hover card. Scalar string/token assertions
 * only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/intellisense-ux.js', import.meta.url),
    'utf8',
);
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in plexiscript.css`);
}

test('intellisense-ux mounts its tooltips through the shared overlay surface', () => {
    assert.match(js, /popup\(HOVER_ID, 'plexiscript-overlay plexiscript-ux-hover'\)/);
    assert.match(js, /'plexiscript-overlay plexiscript-ux-signature'/);
    assert.match(js, /'plexiscript-overlay plexiscript-ux-completions'/);
    // No child ink rule exists, so the overlay colour is the tooltip colour.
    assert.equal(/\.ps-ux-[a-z-]+\s*\{/.test(css), false,
        'ps-ux tooltip children rely on inherited overlay ink');
});

test('overlay tooltip ink is the page ink, not the border separator token', () => {
    const rule = ruleFor('.plexiscript-overlay');
    assert.match(rule, /background:\s*var\(--bg-secondary\)/, 'surface token unchanged');
    assert.match(rule, /color:\s*var\(--text-primary\)/, 'tooltip text uses the themed page ink');
    assert.doesNotMatch(rule, /color:\s*var\(--border\)/,
        'border separator token must not paint tooltip text');
});

/** OKLCH lightnesses (percent) of a token, in declaration order per theme. */
function lightnesses(token) {
    const values = [];
    const re = new RegExp(`--${token}:\\s*oklch\\(\\s*([0-9.]+)%`, 'g');
    let match;
    while ((match = re.exec(variables)) !== null) values.push(Number(match[1]));
    return values;
}

/*
 * Neutral oklch colours (chroma <= 0.02 for these tokens) reduce to CIE
 * lightness: relative luminance Y = ((L*+16)/116)^3 above the linear toe.
 * Scalar approximation is ample here -- the two pairings differ by ~10x.
 */
function contrast(fromPct, againstPct) {
    const luminance = (pct) => (pct > 8 ? Math.pow((pct + 16) / 116, 3) : pct / 903.3);
    const [hi, lo] = [luminance(fromPct), luminance(againstPct)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
}

test('in every theme the border token fails on the surface while page ink passes AA', () => {
    const surfaces = lightnesses('bg-secondary');
    const inks = lightnesses('text-primary');
    const borders = lightnesses('border');
    assert.ok(surfaces.length >= 8, 'token lightnesses found for each theme');
    assert.equal(inks.length, surfaces.length, 'one page ink per surface');
    assert.equal(borders.length, surfaces.length, 'one border token per surface');
    surfaces.forEach((surface, i) => {
        assert.ok(contrast(borders[i], surface) < 2.5,
            `theme ${i}: --border on --bg-secondary is far below AA`);
        assert.ok(contrast(inks[i], surface) >= 4.5,
            `theme ${i}: --text-primary on --bg-secondary clears AA`);
    });
});

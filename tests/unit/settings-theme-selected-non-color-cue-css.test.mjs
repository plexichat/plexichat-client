/**
 * WCAG 1.4.1 / 1.4.11 regression for the Appearance > Color Theme picker.
 *
 * `src/settings.html` renders eight `.theme-option` radios whose visible
 * swatch is `.theme-preview`. The checked rule marked the choice only with a
 * coloured 2px border and an 18%-alpha accent glow. Computed from the live
 * `--accent-rgb` token and the Light swatch's own #f5f5f5 background, that
 * ring is ~1.70:1 -- under the 3:1 minimum for a state indicator -- so the
 * selected Light theme looked identical to an unselected one. The fix pins a
 * Phosphor check inside a high-contrast disc to the checked swatch: a shape
 * cue that reads on both light and dark previews. All original colours and
 * the hover lift stay untouched.
 *
 * Scalar CSS/markup assertions plus numeric contrast math; no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration body for an exact selector (comments stripped, brace-balanced). */
function ruleFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(plain[prev])) prev -= 1;
        if (plain[prev] === ',') continue;
        const open = plain.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in settings.css`);
}

/** WCAG relative luminance of a #rgb/#rrggbb literal. */
function luminance(hex) {
    let value = hex.replace('#', '');
    if (value.length === 3) value = value.split('').map((c) => c + c).join('');
    const channels = [0, 2, 4].map((i) => Number.parseInt(value.slice(i, i + 2), 16) / 255);
    const linear = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrast(hexA, hexB) {
    const a = luminance(hexA);
    const b = luminance(hexB);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function hexOf(rgbTriplet) {
    return '#' + rgbTriplet.split(',').map((n) => Number(n.trim()).toString(16).padStart(2, '0')).join('');
}

test('the theme picker renders a Light swatch whose selection ring failed 3:1', () => {
    const light = ruleFor('.theme-preview.light');
    assert.match(light, /#f5f5f5/, 'Light swatch background literal is the surface under test');
    const accent = variables.match(/--accent-rgb:\s*([\d,\s]+);/);
    assert.ok(accent, 'the live accent RGB token must exist');
    const ring = hexOf(accent[1]);
    assert.ok(contrast(ring, '#f5f5f5') < 3,
        `the old accent ring must be below the 3:1 state-indicator floor, got ${contrast(ring, '#f5f5f5').toFixed(2)}:1`);
});

test('checked swatch keeps every original colour token untouched', () => {
    const checked = ruleFor('.theme-option input:checked + .theme-preview');
    assert.match(checked, /border-color:\s*var\(--accent\)\s*;/);
    assert.match(checked, /box-shadow:\s*0 0 0 3px rgb\(var\(--accent-rgb\), 0\.18\)\s*;/);
    assert.match(ruleFor('.theme-option:hover .theme-preview'), /transform:\s*translateY\(-2px\)\s*;/,
        'the hover lift is unchanged');
});

test('checked swatch carries a Phosphor check shape cue pinned to its corner', () => {
    const cue = ruleFor('.theme-option input:checked + .theme-preview::before');
    assert.equal(cue.includes('content: "\\f33e";'), true, 'Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true);
    assert.equal(cue.includes('position: absolute;'), true);
    assert.equal(cue.includes('top: 2px;'), true);
    assert.equal(cue.includes('right: 2px;'), true);
});

test('the cue is high contrast on both light and dark swatches', () => {
    const cue = ruleFor('.theme-option input:checked + .theme-preview::before');
    const disc = cue.match(/background:\s*(#[0-9a-f]{3,8})\s*;/i);
    const ink = cue.match(/color:\s*(#[0-9a-f]{3,8})\s*;/i);
    assert.ok(disc && ink, 'the cue needs an explicit disc and glyph ink');
    assert.ok(contrast(ink[1], disc[1]) >= 4.5,
        `glyph/disc contrast must clear AA, got ${contrast(ink[1], disc[1]).toFixed(2)}:1`);
    assert.ok(contrast(disc[1], '#f5f5f5') >= 1, 'disc is an explicit painted shape on the swatch');
    assert.ok(contrast(disc[1], '#1a1a2e') >= 3,
        `disc must also read on the dark swatch, got ${contrast(disc[1], '#1a1a2e').toFixed(2)}:1`);
});

test('the cue is exclusive to the checked state and anchored to the swatch', () => {
    assert.match(ruleFor('.theme-preview'), /position:\s*relative\s*;/,
        'the swatch must be the containing block for the absolute cue');
    assert.equal(/\n\.theme-preview::before\s*\{/.test(css), false,
        'an unselected swatch must not carry the check');
    assert.equal(ruleFor('.theme-preview').includes('\\f33e'), false,
        'base swatch rule carries no glyph');
    assert.match(html, /class="theme-preview light"/, 'the affected swatch is really rendered');
});

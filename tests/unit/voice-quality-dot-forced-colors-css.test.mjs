/**
 * Voice quality dot in Windows High Contrast (`forced-colors: active`).
 *
 * `.voice-quality-dot` marks Good / Fair / Poor only with an author
 * `background` fill (token rules with `!important` in features/voice.css,
 * outranking the renderer's inline bare-colour fill) and the 6px dot in
 * layout/user-panel.css has no border. forced-colors collapses every
 * author fill to Canvas, so the dot vanished against the participant row
 * and all three states read identically -- unlike its siblings
 * `.voice-rec-dot`, `.recording-dot`, `.presence-dot`, `.server-status-dot`
 * and the AutoMod `.status-dot`, which all remap to system colours.
 * voice.css now remaps Good/Fair/Poor to distinct system colours with a
 * CanvasText edge in a forced-colors block. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/voice.css', import.meta.url),
    'utf8',
);
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

function balancedFrom(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block');
}

function ruleBodyAfter(source, selector, from = 0) {
    const marker = `${selector} {`;
    const at = source.indexOf(marker, from);
    assert.notEqual(at, -1, `${selector} not found`);
    return balancedFrom(source, source.indexOf('{', at));
}

function forcedColorsBlockFor(selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    for (;;) {
        const start = plain.indexOf(marker, from);
        assert.notEqual(start, -1, `no forced-colors block covers ${selector}`);
        const body = balancedFrom(plain, plain.indexOf('{', start));
        if (body.includes(selector)) return body;
        from = start + marker.length;
    }
}

const STATES = [
    ['Good', '--success', 'Highlight'],
    ['Fair', '--warning', 'LinkText'],
    ['Poor', '--danger', 'ButtonText'],
];

test('base dots unchanged: each quality state is a token fill with !important, no border', () => {
    for (const [label, token] of STATES) {
        const selector = `.voice-quality-dot[aria-label="Connection quality: ${label}"]`;
        const base = ruleBodyAfter(plain, selector);
        assert.match(base, new RegExp(`background:\\s*var\\(${token}\\)\\s*!important\\s*;`), `${label} base fill`);
        assert.doesNotMatch(base, /border\s*:/, `${label} base rule has no border to survive forced-colors`);
    }
});

test('forced-colors remaps each quality state to a distinct system colour with a CanvasText edge', () => {
    const edge = forcedColorsBlockFor('.voice-quality-dot {');
    assert.match(edge, /\.voice-quality-dot \{[^}]*border:\s*1px solid CanvasText\s*;/,
        'the 1px CanvasText edge sits inside the border-box 6px box');

    const fills = [];
    for (const [label, , system] of STATES) {
        const selector = `.voice-quality-dot[aria-label="Connection quality: ${label}"]`;
        const block = forcedColorsBlockFor(selector);
        assert.match(block, new RegExp(`background:\\s*${system}\\s*!important\\s*;`),
            `${label} keeps a system fill (Highlight/LinkText/ButtonText) instead of collapsing to Canvas`);
        fills.push(system);
    }
    assert.equal(new Set(fills).size, fills.length, 'quality states must map to distinct system colours');
    assert.doesNotMatch(edge, /var\(--(success|warning|danger)\)/,
        'no author quality token survives inside the forced-colors remap');
});

test('the forced-colors remap follows the base quality rules and keeps !important', () => {
    const baseAt = plain.indexOf('.voice-quality-dot[aria-label="Connection quality: Poor"] {');
    assert.notEqual(baseAt, -1, 'base Poor rule found');
    const mediaAt = plain.indexOf('@media (forced-colors: active)', baseAt);
    assert.notEqual(mediaAt, -1, 'a forced-colors block follows the base Poor rule');
    assert.equal(mediaAt > baseAt, true, 'later block wins at equal specificity/importance');
    const block = balancedFrom(plain, plain.indexOf('{', mediaAt));
    assert.equal((block.match(/!important/g) || []).length, 3,
        'all three remaps keep !important to outrank the renderer inline fill');
});

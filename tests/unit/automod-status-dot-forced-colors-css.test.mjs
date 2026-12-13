/**
 * AutoMod status dot in Windows High Contrast (`forced-colors: active`).
 *
 * `.status-dot.active` (enabled) is a solid disc painted only with the author
 * `--success` fill and no border, while `.status-dot.inactive` (disabled) is
 * a hollow ring drawn with a real 1px border. forced-colors collapses the
 * solid author fill to Canvas, so the enabled dot vanished against the
 * settings-table row while the disabled ring survived -- inverting the shape
 * cue the dot exists to provide (see automod-status-dot-css.test.mjs).
 * servers.css now remaps the solid disc to a Highlight fill with a CanvasText
 * edge and keeps the hollow variant hollow on Canvas in a forced-colors
 * block. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/servers.css', import.meta.url),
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

function ruleBody(selector) {
    const marker = `${selector} {`;
    const at = plain.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in servers.css`);
    const open = plain.indexOf('{', at);
    return balancedFrom(plain, open);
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

test('base dots unchanged: active is a borderless success disc, inactive a hollow ring', () => {
    const active = ruleBody('.status-dot.active');
    assert.match(active, /background:\s*var\(--success\)\s*;/);
    assert.doesNotMatch(active, /border\s*:/, 'active base rule has no border to survive forced-colors');
    const inactive = ruleBody('.status-dot.inactive');
    assert.match(inactive, /background:\s*transparent\s*;/);
    assert.match(inactive, /border:\s*1px solid var\(--text-muted\)\s*;/);
});

test('forced-colors remaps the enabled disc to a Highlight fill with a CanvasText edge', () => {
    const block = forcedColorsBlockFor('.status-dot');
    assert.match(block, /\.status-dot \{[^}]*border:\s*1px solid CanvasText\s*;/,
        'the 1px CanvasText edge sits inside the border-box token size');
    assert.match(block, /\.status-dot\.active \{[^}]*background:\s*Highlight\s*;/,
        'the solid disc keeps a fill instead of collapsing to Canvas');
});

test('forced-colors keeps the disabled variant hollow and distinct from the enabled disc', () => {
    const block = forcedColorsBlockFor('.status-dot.inactive');
    assert.match(block, /\.status-dot\.inactive \{[^}]*background:\s*Canvas\s*;/,
        'hollow interior matches the row so only the ring shows');
    assert.match(block, /\.status-dot\.inactive \{[^}]*border-color:\s*CanvasText\s*;/);
    assert.doesNotMatch(block, /var\(--/,
        'no author colour token survives inside the forced-colors remap');
});

test('the forced-colors remap follows the base rules', () => {
    const baseAt = plain.indexOf('.status-dot.inactive {');
    const mediaAt = plain.indexOf('@media (forced-colors: active)', baseAt);
    assert.notEqual(mediaAt, -1, 'a forced-colors block follows the base inactive rule');
    assert.equal(mediaAt > baseAt, true);
});

/**
 * Server-rail activity dot in Windows High Contrast (`forced-colors: active`).
 *
 * The dot is filled only with the author `--accent` background. forced-colors
 * collapses author backgrounds to Canvas, so on an inactive tile the dot lost
 * its solid fill and read as an empty ring; every other dot in the cascade
 * (presence, recording, server-status) already gets a forced-colors remap.
 * sidebar.css now remaps the activity dot to a Highlight fill with a
 * CanvasText edge, which stays separate from both the Canvas inactive tile
 * and the Highlight active tile. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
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
    assert.notEqual(at, -1, `${selector} not found in sidebar.css`);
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

test('base activity dot is unchanged: accent fill, round, 12px', () => {
    const dot = ruleBody('.server-item .activity-dot');
    assert.match(dot, /background:\s*var\(--accent\)\s*;/);
    assert.match(dot, /width:\s*12px\s*;/);
    assert.match(dot, /height:\s*12px\s*;/);
    assert.match(dot, /border-radius:\s*var\(--radius-full\)\s*;/);
});

test('forced-colors remaps the activity dot to the Highlight fill', () => {
    const block = forcedColorsBlockFor('.server-item .activity-dot');
    assert.match(block, /\.server-item \.activity-dot \{[^}]*background:\s*Highlight\s*;/,
        'the dot keeps a solid fill instead of collapsing to Canvas');
    assert.doesNotMatch(block, /--accent/,
        'no author accent token survives inside the forced-colors remap');
});

test('forced-colors gives the activity dot a CanvasText edge', () => {
    const block = forcedColorsBlockFor('.server-item .activity-dot');
    assert.match(block, /\.server-item \.activity-dot \{[^}]*border-color:\s*CanvasText\s*;/,
        'the edge separates the Highlight disc from a Highlight active tile');
});

/**
 * WCAG 2.4.7 regression for the visually-hidden native controls in Settings.
 * The switch/choice-card inputs are clipped to 1px and their keyboard ring is
 * drawn on a visible sibling via `box-shadow: var(--focus-ring)`. In
 * forced-colors, box-shadows are stripped and the global `:focus-visible`
 * outline lands on the clipped input, leaving no visible focus indicator.
 *
 * These tests read stylesheets as text and assert scalar CSS contracts - no
 * DOM and no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const reset = readFileSync(
    new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const inputs = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8');
const settings = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const HIDDEN_INPUT_SELECTORS = [
    '.toggle input:focus-visible + .toggle-slider',
    '.theme-option input:focus-visible + .theme-preview',
    '.accent-option input:focus-visible + span',
    '.layout-mode-option input:focus-visible + .layout-mode-card',
];

/** Declaration bodies of every `@media (forced-colors: active)` block. */
function forcedColorsBlocks(css) {
    const needle = '@media (forced-colors: active)';
    const blocks = [];
    let from = 0;
    while (true) {
        const start = css.indexOf(needle, from);
        if (start === -1) break;
        const open = css.indexOf('{', start);
        assert.notEqual(open, -1, 'forced-colors block has no opening brace');
        let depth = 0;
        let end = -1;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors block');
        blocks.push(css.slice(open + 1, end));
        from = end + 1;
    }
    return blocks;
}

test('normal themes draw each hidden-input ring with the --focus-ring token', () => {
    assert.equal(
        /\.toggle input:focus-visible \+ \.toggle-slider\s*\{[^}]*box-shadow:\s*var\(--focus-ring\)\s*;/.test(inputs),
        true, 'switch slider ring');
    assert.equal(
        /\.theme-option input:focus-visible \+ \.theme-preview\s*\{[^}]*box-shadow:\s*var\(--focus-ring\)\s*;/.test(settings),
        true, 'theme preview ring');
    assert.equal(
        /\.accent-option input:focus-visible \+ span\s*\{[^}]*box-shadow:\s*var\(--focus-ring\)\s*;/.test(settings),
        true, 'accent swatch ring');
    assert.equal(
        /\.layout-mode-option input:focus-visible \+ \.layout-mode-card\s*\{[^}]*box-shadow:\s*var\(--focus-ring\)\s*;/.test(settings),
        true, 'layout card ring');
    assert.equal(/--focus-ring:\s*[^;]*var\(--ring\)/.test(tokens), true,
        '--focus-ring must stay an alias of --ring');
    assert.equal(/--ring:\s*var\(--accent(-ink)?\)\s*;/.test(tokens), true,
        '--ring must stay theme-aware');
});

test('forced-colors outlines the visible sibling of every hidden-input control', () => {
    const blocks = forcedColorsBlocks(reset);
    assert.equal(blocks.length >= 2, true,
        'expected the global block and the hidden-input sibling block');
    const sibling = blocks.find((body) =>
        /outline:\s*2px solid CanvasText\s*;/.test(body) &&
        !/!important/.test(body));
    assert.ok(sibling, 'expected a forced-colors sibling outline block');
    for (const selector of HIDDEN_INPUT_SELECTORS) {
        assert.equal(sibling.includes(selector), true,
            `${selector} missing from the forced-colors sibling block`);
    }
    assert.equal(/outline-offset:\s*2px\s*;/.test(sibling), true,
        'the sibling ring needs an offset to stay visible');
});

test('global forced-colors focus rule still wins with !important', () => {
    const blocks = forcedColorsBlocks(reset);
    assert.equal(
        /:focus-visible\s*\{[\s\S]*outline:\s*2px solid CanvasText\s+!important\s*;[\s\S]*outline-offset:\s*2px\s+!important\s*;/.test(blocks[0]),
        true);
});

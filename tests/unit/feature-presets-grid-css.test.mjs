/**
 * Onboarding presets modal: showOnboardingPresets() in
 * src/js/features/onboarding.js emits a `.feature-presets-grid` holding
 * `.feature-preset-card` tiles (icon, name, description and an Apply button).
 * None of those classes had a CSS rule anywhere in the committed cascade, so
 * the tiles stacked into one unspaced full-width block with the icon, name,
 * description and button running together as ordinary body text.
 *
 * Assert that the emitted classes are styled by a token-backed responsive
 * grid plus compact themed card, and that the emission is non-vacuous.
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/servers.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/features/onboarding.js', import.meta.url)),
    'utf8',
);

const FEATURES = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/features/index.js', import.meta.url)),
    'utf8',
);

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = CSS.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return CSS.slice(open + 1, close);
}

test('the preset grid and its tile parts are emitted by the live onboarding view', () => {
    assert.match(JS, /class="feature-presets-grid"/, 'grid wrapper is emitted');
    assert.match(JS, /class="feature-preset-card"/, 'card tile is emitted');
    assert.match(JS, /class="feature-preset-icon"/, 'icon is emitted');
    assert.match(JS, /class="feature-preset-name"/, 'name is emitted');
    assert.match(JS, /class="feature-preset-desc"/, 'description is emitted');
    assert.match(JS, /class="btn btn-primary btn-sm feature-apply-preset-btn"/, 'Apply button is emitted');
    assert.match(JS, /export async function showOnboardingPresets/, 'view is exported');
    assert.match(FEATURES, /showOnboardingPresets:\s*onboarding\.showOnboardingPresets/, 'view is mounted');
    for (const selector of [
        '.feature-presets-grid',
        '.feature-preset-card',
        '.feature-preset-icon',
        '.feature-preset-name',
        '.feature-preset-desc',
        '.feature-preset-card .feature-apply-preset-btn',
    ]) {
        assert.match(CSS, new RegExp(`${selector.replace(/[.*]/g, '\\$&')}\\s*\\{`), `emitted class has a CSS rule: ${selector}`);
    }
});

test('the grid uses token-spaced responsive columns so tiles wrap instead of stacking', () => {
    const grid = blockFor('.feature-presets-grid');
    assert.match(grid, /display:\s*grid\s*;/, 'tiles are laid out as a grid');
    assert.match(grid, /grid-template-columns:\s*repeat\(\s*auto-fill\s*,/, 'responsive auto-fill columns');
    assert.match(grid, /gap:\s*var\(--space-md\)\s*;/, 'token-backed gap, not a magic length');
    assert.match(grid, /margin:\s*0\s*;/, 'grid does not add an outer margin');
});

test('each tile is a compact token-spaced column with themed chrome', () => {
    const card = blockFor('.feature-preset-card');
    assert.match(card, /display:\s*flex\s*;/, 'card is a flex container');
    assert.match(card, /flex-direction:\s*column\s*;/, 'parts stack in a column');
    assert.match(card, /gap:\s*var\(--space-sm\)\s*;/, 'token-backed inner gap');
    assert.match(card, /min-width:\s*0\s*;/, 'card can shrink inside a grid track');
    assert.match(card, /padding:\s*var\(--space-md\)\s*;/, 'token-backed padding');
    assert.match(card, /background:\s*var\(--bg-secondary\)\s*;/, 'themed surface');
    assert.match(card, /border:\s*1px solid var\(--border\)\s*;/, 'themed border');
    assert.match(card, /border-radius:\s*var\(--radius-md\)\s*;/, 'token-backed radius');
});

test('tile typography and the pinned Apply button use theme tokens', () => {
    const icon = blockFor('.feature-preset-icon');
    assert.match(icon, /color:\s*var\(--accent\)\s*;/, 'accent ink');
    assert.match(icon, /font-size:\s*var\(--text-xl\)\s*;/, 'token-sized icon');
    const name = blockFor('.feature-preset-name');
    assert.match(name, /font-size:\s*var\(--text-sm\)\s*;/, 'token-sized name');
    assert.match(name, /color:\s*var\(--text-primary\)\s*;/, 'primary ink');
    const desc = blockFor('.feature-preset-desc');
    assert.match(desc, /font-size:\s*var\(--text-xs\)\s*;/, 'token-sized description');
    assert.match(desc, /color:\s*var\(--text-muted\)\s*;/, 'muted ink');
    const apply = blockFor('.feature-preset-card .feature-apply-preset-btn');
    assert.match(apply, /margin-top:\s*auto\s*;/, 'Apply button stays pinned to the tile foot');
});

test('the preset rules introduce no hardcoded colour', () => {
    for (const selector of [
        '.feature-presets-grid',
        '.feature-preset-card',
        '.feature-preset-icon',
        '.feature-preset-name',
        '.feature-preset-desc',
        '.feature-preset-card .feature-apply-preset-btn',
    ]) {
        assert.doesNotMatch(blockFor(selector), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, `no colour literals in ${selector}`);
    }
});

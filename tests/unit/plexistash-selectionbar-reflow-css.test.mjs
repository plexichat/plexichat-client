/**
 * WCAG 1.4.10 reflow guard for the PlexiStash file-manager selection bar.
 *
 * `.plexistash-selectionbar` was a `flex` row with a fixed `gap:10px` and no
 * wrapping. createStashHome() mounts the "N selected" counter beside
 * `.plexistash-selection-actions`, itself a `flex` row of four icon+label
 * `plexistash-command` buttons (Download / Pin / Delete / Clear) built by
 * commandButton(). The main pane narrows inside the 232px-sidebar grid at a
 * 320px viewport / 200% zoom, so the counter and the action cluster could not
 * stack and the buttons broke alignment. Let both rows wrap onto token-spaced
 * lines while keeping one row whenever they fit; every labelled segment stays
 * one line. Geometry only: colours, type, padding and the segment set stay.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = read('../../src/css/base/variables.css');
const JS = read('../../src/js/suite/apps/plexistash/stash-home.js');

function blockFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let m;
    while ((m = re.exec(CSS)) !== null) {
        const open = CSS.indexOf('{', m.index + m[0].length - 1);
        const close = CSS.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for ${selector}`);
        return CSS.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

function blockContaining(needle) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(CSS)) !== null) {
        if (m[1].includes(needle)) return m[2];
    }
    assert.fail(`missing CSS rule containing: ${needle}`);
}

test('selection bar still mounts the counter and four icon+label commands', () => {
    assert.match(JS, /selectionBar\.className = 'plexistash-selectionbar';/, 'selection bar still rendered');
    assert.match(JS, /selectionText\.dataset\.stashSelectionText = '';/, 'counter segment still present');
    assert.match(JS, /selectionActions\.className = 'plexistash-selection-actions';/, 'action cluster still present');
    assert.match(JS, /selectionBar\.append\(selectionText, selectionActions\);/, 'both segments mount in one row');
    for (const call of [
        /commandButton\('Download', 'download-simple'/,
        /commandButton\('Pin', 'push-pin'/,
        /commandButton\('Delete', 'trash'/,
        /commandButton\('Clear', 'x'/,
    ]) assert.match(JS, call, 'icon+label command segment still mounted');
    assert.match(JS, /button\.append\(iconElement\(icon\), document\.createTextNode\(` \$\{label\}`\)\);/,
        'commandButton still builds an icon + label segment');
});

test('selection bar stays a space-between flex row with unchanged chrome', () => {
    const bar = blockFor('.plexistash-selectionbar');
    assert.match(bar, /display:\s*flex\b/);
    assert.match(bar, /align-items:\s*center\b/);
    assert.match(bar, /justify-content:\s*space-between\b/);
    assert.match(bar, /padding:\s*6px 12px\s*;/);
    assert.match(bar, /border-bottom:\s*1px solid var\(--border\)\s*;/);
    assert.match(bar, /background:\s*var\(--accent-soft\)\s*;/);
});

test('selection bar reflows instead of clipping its action cluster', () => {
    const bar = blockFor('.plexistash-selectionbar');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(bar, /flex-wrap:\s*nowrap\b/);
    assert.match(bar, /gap:\s*var\(--space-xs\)\s+var\(--space-3\)\s*;/, 'row and column gaps are token-backed');
    assert.doesNotMatch(bar, /gap:\s*var\(--space-xs\)\s*;/, 'column gap is explicitly set');
    assert.doesNotMatch(bar, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('icon+label action cluster wraps with token-spaced rows', () => {
    const actions = blockFor('.plexistash-selection-actions');
    assert.match(actions, /display:\s*flex\b/);
    assert.match(actions, /align-items:\s*center\b/);
    assert.match(actions, /flex-wrap:\s*wrap\b/);
    assert.match(actions, /gap:\s*var\(--space-3xs\)\s+var\(--space-3xs\)\s*;/, 'old 2px gap, token-backed');
    assert.doesNotMatch(actions, /gap:\s*var\(--space-3xs\)\s*;/, 'both gaps are explicitly set');
    assert.doesNotMatch(actions, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('each labelled segment stays a single line', () => {
    const counter = blockContaining('.plexistash-selectionbar [data-stash-selection-text],');
    assert.match(counter, /white-space:\s*nowrap\b/, 'counter stays one line');
    const buttons = blockContaining('.plexistash-selectionbar .plexistash-selection-actions > *');
    assert.match(buttons, /white-space:\s*nowrap\b/, 'icon+label buttons stay atomic');
});

test('spacing tokens resolve to the original gaps', () => {
    assert.match(TOKENS, /--space-3:\s*12px\s*;/, '--space-3 remains 12px');
    assert.match(TOKENS, /--space-3xs:\s*2px\s*;/, '--space-3xs remains 2px');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 remains 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('the host pane narrows inside the file-manager grid', () => {
    assert.match(JS, /main\.className = 'plexistash-main';/, 'main pane still rendered');
    const grid = blockFor('.plexistash-filemanager');
    assert.match(grid, /grid-template-columns:\s*232px minmax\(0, 1fr\)\s*;/, 'main pane can narrow');
});

test('fix is geometry-only: no colour or type token changed', () => {
    for (const selector of ['.plexistash-selectionbar', '.plexistash-selection-actions']) {
        const block = blockFor(selector);
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
        const fills = [...block.matchAll(/\b(?:color|background):\s*([^;]+);/g)];
        for (const decl of fills) {
            assert.match(decl[1], /^var\(/, 'colour and fill stay token-backed');
        }
    }
});

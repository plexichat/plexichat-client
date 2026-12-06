/**
 * WCAG 1.4.10 reflow guard for the fullscreen server-settings modal.
 *
 * `.server-settings-layout` is a fixed two-column flex row: a 220px sidebar
 * (flex-shrink: 0) next to `.server-settings-main`, which carries 40px 60px
 * padding. At 320px CSS width (400% zoom) those tracks need ~340px, and the
 * fullscreen modal clipped the settings content. No responsive rule existed
 * for this layout.
 *
 * The fix stacks the two columns below the mobile breakpoint and replaces the
 * large fixed padding with the standard spacing token, so content reflows in
 * one column. All of it is media-query scoped, so the desktop row is intact.
 *
 * Read the stylesheets directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const responsive = load('utilities/responsive.css');
const sidebar = load('layout/sidebar.css');
const mainContent = load('layout/main-content.css');
const grid = load('layout/grid.css');

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

/** Whole at-rule body, matched by its opening text. */
function atRule(source, marker) {
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing at-rule: ${marker}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        if (source[i] === '}') {
            depth--;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced at-rule: ${marker}`);
}

const narrow = atRule(responsive, '@media (width <= 768px)');

test('desktop server settings keeps its two-column row', () => {
    const layout = blockFor(grid, '.server-settings-layout');
    assert.match(layout, /display:\s*flex\b/);
    assert.doesNotMatch(layout, /flex-direction:\s*column\b/);
    assert.match(blockFor(sidebar, '.server-settings-sidebar'), /width:\s*220px\b/);
    assert.match(blockFor(mainContent, '.server-settings-main'), /padding:\s*40px 60px\b/);
});

test('narrow rule stacks the columns instead of clipping them', () => {
    assert.match(blockFor(narrow, '.server-settings-layout'), /flex-direction:\s*column\b/);
    assert.match(blockFor(narrow, '.server-settings-sidebar'), /width:\s*100%(?:\s|;|$)/);
    assert.match(blockFor(narrow, '.server-settings-sidebar'), /max-height:\s*\d+vh\b/);
    assert.match(blockFor(narrow, '.server-settings-main'), /min-width:\s*0\b/);
    assert.match(blockFor(narrow, '.server-settings-main'), /padding:\s*var\(--space-md\)/);
});

test('narrow rule drops the fixed sidebar track and large padding', () => {
    assert.doesNotMatch(narrow, /width:\s*220px\b/);
    assert.doesNotMatch(blockFor(narrow, '.server-settings-main'), /padding:\s*40px 60px\b/);
});

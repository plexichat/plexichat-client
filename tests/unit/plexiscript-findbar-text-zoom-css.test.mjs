/**
 * WCAG 1.4.10 reflow / 1.4.4 text-resize guard for the PlexiScript find bar.
 *
 * `.plexiscript-find-btn` is a fixed 26x24px box with `padding: 0`, but the
 * bar mounts both icon-only buttons and text-labelled ones: the replace
 * controls render the literal labels "R" and "All" (findreplace.js). At 200%
 * text zoom `--text-xs` doubles to 24px, so "All" is ~33px wide and its line
 * box ~29px tall inside a 26x24 box: the label overflows the control and
 * overlaps its neighbours (the bar itself already wraps). Keep the 26x24
 * default as a floor and let the box grow with its label instead.
 *
 * Scalar string assertions only -- no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/plexiscript/findreplace.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    const match = re.exec(plain);
    assert.notEqual(match, null, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the find bar really mounts text-labelled controls (non-vacuity)', () => {
    assert.match(JS, /class="plexiscript-find-btn[^"]*"[^>]*>R<\/button>/,
        'the replace button renders the text label "R"');
    assert.match(JS, /class="plexiscript-find-btn[^"]*"[^>]*>All<\/button>/,
        'the replace-all button renders the text label "All"');
    assert.match(JS, /class="plexiscript-find-btn[^"]*"[^>]*><i class="ph /,
        'icon-only buttons share the same class');
});

test('the control is not pinned to a fixed box that clips a doubled label', () => {
    const block = blockFor('.plexiscript-find-btn');
    assert.doesNotMatch(block, /(?:^|;)\s*width:\s*\d+px\s*;/,
        'a fixed width clips "All" at 200% text zoom');
    assert.doesNotMatch(block, /(?:^|;)\s*height:\s*\d+px\s*;/,
        'a fixed height clips the doubled line box');
    assert.match(block, /min-width:\s*26px\s*;/,
        'the 26px default width is preserved as a floor');
    assert.match(block, /min-height:\s*24px\s*;/,
        'the 24px default height is preserved as a floor');
});

test('a text label keeps inline breathing room instead of flush borders', () => {
    const block = blockFor('.plexiscript-find-btn');
    assert.doesNotMatch(block, /(?:^|;)\s*padding:\s*0\s*;/,
        'zero padding leaves "All" touching the border once the box grows');
    assert.match(block, /padding:\s*0 var\(--space-1\)\s*;/,
        'inline padding uses the existing spacing token');
});

test('the bar keeps wrapping so grown controls stack instead of overflowing', () => {
    assert.match(blockFor('.plexiscript-findbar'), /flex-wrap:\s*wrap\s*;/);
});

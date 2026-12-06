/**
 * Palette search-input focus ring — scalar CSS-text assertions only.
 *
 * The palette panel (`.pcx-palette-panel`) is an overflow:hidden, rounded
 * shell. `.pcx-palette-input:focus-visible` drew its keyboard ring with a
 * negative `outline-offset`, which pulled the indicator into the clipped
 * shell edge. Both palette stylesheets now draw the same 2px --ring marker
 * as an inset box-shadow, so it stays inside the input and cannot be cut
 * off by the panel. No happy-dom, no DOM-node deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(css, selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

const files = [
    '../../src/css/components/command-palette.css',
    '../../src/css/components/palette-core.css',
];

for (const file of files) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');

    test(`${file}: clipped panel still clips its overflow`, () => {
        assert.match(blockFor(css, '.pcx-palette-panel'), /overflow:\s*hidden\s*;/);
    });

    test(`${file}: keyboard ring is inset, not a clipped negative outline`, () => {
        const focus = blockFor(css, '.pcx-palette-input:focus-visible');
        assert.match(
            focus,
            /box-shadow:\s*inset\s+0\s+0\s+0\s+2px\s+var\(--ring,\s*var\(--accent\)\)\s*;/,
            'focus ring uses an inset token-backed box-shadow',
        );
        assert.equal(
            /outline-offset:\s*-/.test(focus),
            false,
            'no negative outline-offset that the panel could clip',
        );
    });

    test(`${file}: base input styling is untouched`, () => {
        const base = blockFor(css, '.pcx-palette-input');
        assert.match(base, /border:\s*0\s*;/);
        assert.match(base, /border-bottom:\s*1px solid var\(--border\)\s*;/);
    });
}

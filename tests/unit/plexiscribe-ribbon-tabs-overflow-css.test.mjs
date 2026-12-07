/**
 * PlexiScribe ribbon tab strip - scalar CSS-text assertions only.
 *
 * buildRibbonToolbarHtml() (src/js/plexiscribe/modal-ui.js) mounts five
 * labelled tabs in `.plexiscribe-ribbon-tabs` inside a modal whose content has
 * `overflow: hidden`. The strip was a plain nowrap flex row with no overflow
 * handling, so at phone widths the rightmost tabs were clipped and unreachable.
 * The strip now scrolls horizontally (same pattern as the PlexiSum/Stash
 * ribbons) and its tabs keep their full labelled width. No happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscribe.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscribe/modal-ui.js');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('live markup mounts all five labelled ribbon tabs (non-vacuity)', () => {
    assert.match(js, /class="plexiscribe-ribbon-tabs"/, 'tab strip is rendered');
    assert.match(
        js,
        /\['Home', 'Insert', 'Layout', 'References', 'Review'\]/,
        'five labelled tabs are emitted',
    );
});

test('modal content still clips overflow, so the strip must scroll itself', () => {
    assert.match(
        blockFor('.plexiscribe-modal .modal-content.plexiscribe-content'),
        /overflow:\s*hidden\s*;/,
        'modal remains clipped; scrolling belongs on the tab strip',
    );
});

test('ribbon tab strip scrolls horizontally instead of clipping its controls', () => {
    const strip = blockFor('.plexiscribe-ribbon-tabs');
    assert.match(strip, /display:\s*flex\s*;/, 'strip stays a flex row');
    assert.match(strip, /overflow-x:\s*auto\s*;/, 'wide strip scrolls instead of being clipped');
    assert.match(strip, /scrollbar-width:\s*thin\s*;/, 'scrollbar stays unobtrusive');
    assert.match(strip, /overscroll-behavior-x:\s*contain\s*;/, 'scroll does not chain to the page');
});

test('tabs keep their full labelled width while scrolling', () => {
    const tab = blockFor('.plexiscribe-ribbon-tab');
    assert.match(tab, /flex:\s*0\s+0\s+auto\s*;/, 'tabs do not shrink below labelled width');
});

test('existing strip geometry and themed tokens are preserved', () => {
    const strip = blockFor('.plexiscribe-ribbon-tabs');
    assert.match(strip, /gap:\s*0\s*;/, 'tab adjacency unchanged');
    assert.match(strip, /padding:\s*0\s+12px\s*;/, 'strip gutter unchanged');
    assert.match(strip, /border-bottom:\s*1px solid var\(--border-strong\)\s*;/, 'themed divider unchanged');
});

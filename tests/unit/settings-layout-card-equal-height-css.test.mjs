/**
 * Appearance layout-card grid equal-height guard.
 *
 * `.layout-mode-options` is a flex row of `<label class="layout-mode-option">`
 * choices, each wrapping a `.layout-mode-card` surface. The row stretches the
 * labels to a shared height, but the cards inside them kept their own
 * intrinsic heights. The cards' `<small>` captions differ in length (the
 * longer wraps to two lines), so the two visible card surfaces ended up at
 * different heights in the same row. Making each label a flex box and letting
 * its card grow fills the stretched label, so the pair reads as one aligned
 * grid row.
 *
 * Reads the committed stylesheet/HTML as text: scalar/attribute assertions
 * only, no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const html = readFileSync(
    new URL('../../src/settings.html', import.meta.url),
    'utf8',
);
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of a selector that starts a line, comments stripped. */
function ruleBlock(selector) {
    const re = new RegExp(`^\\${selector}\\s*\\{([^}]*)\\}`, 'm');
    const m = plain.match(re);
    assert.ok(m, `missing CSS rule: ${selector}`);
    return m[1];
}

/** The standalone (cursor-bearing) .layout-mode-option rule, not the shared prelude. */
function optionBlock() {
    const m = plain.match(/\.layout-mode-option\s*\{\s*cursor:\s*pointer\s*;([^}]*)\}/);
    assert.ok(m, 'missing standalone .layout-mode-option rule');
    return m[1];
}

test('the appearance grid renders two choice cards with unequal captions', () => {
    const start = html.indexOf('class="layout-mode-options"');
    assert.notEqual(start, -1, 'layout-mode-options grid missing from settings.html');
    const end = html.indexOf('</section>', start);
    assert.ok(end > start, 'appearance section is not closed');
    const grid = html.slice(start, end);
    assert.equal((grid.match(/class="layout-mode-option"/g) || []).length, 2,
        'two layout-mode choice labels expected');
    assert.equal((grid.match(/class="layout-mode-card"/g) || []).length, 2,
        'two layout-mode card surfaces expected');
    assert.match(grid, /Horizontal top bar/, 'first caption present');
    assert.match(grid, /Bottom nav &amp; slide-out/, 'second, longer caption present');
});

test('the layout-mode row is a stretch flex row', () => {
    const row = ruleBlock('.layout-mode-options');
    assert.match(row, /display:\s*flex\s*;/, 'choice row must be flex');
    assert.doesNotMatch(row, /align-items:\s*(start|flex-start|center)\s*;/,
        'row must keep the default stretch so labels share a height');
});

test('each choice label is a flex box so its card can fill the label', () => {
    assert.match(
        optionBlock(),
        /display:\s*flex\s*;/,
        'the label must be a flex container for the card to stretch in it',
    );
});

test('the card grows to fill the stretched label height', () => {
    const card = ruleBlock('.layout-mode-card');
    assert.match(
        card,
        /flex:\s*1\s*;/,
        'the card must grow to the shared label height, not keep an intrinsic one',
    );
    assert.match(card, /min-width:\s*180px\s*;/, 'card floor width must stay');
    assert.match(card, /display:\s*flex\s*;/, 'card keeps its column flex layout');
    assert.match(card, /position:\s*relative\s*;/, 'selected-state cue anchor must stay');
});

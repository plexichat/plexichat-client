/**
 * Toggle knob RTL slide guard.
 *
 * `.toggle-slider::after` is the visible thumb of the switch. It rested at
 * the physical `left: 3px` and the checked state slid it with
 * `translateX(18px)` - always rightward. Under `dir=rtl` the inline start of
 * the track is the right edge, so the thumb must rest on the right and travel
 * left when checked; otherwise the "on" position moves away from the inline
 * end and the knob overflows the trailing side of the track.
 *
 * The resting offset is now the logical `inset-inline-start`, and a
 * `[dir="rtl"]` override flips the transform's sign. LTR is unchanged: the
 * logical offset resolves to `left: 3px` and the checked rule keeps its
 * `translateX(18px)`.
 *
 * This test reads the stylesheet as text and asserts the rules/properties
 * exist; it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length - 1;
}

/** Declaration block for an exact selector prelude. */
function ruleFor(css, selector) {
    const escaped = selector.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in inputs.css`);
    const open = css.indexOf('{', match.index);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

const thumb = ruleFor(source, '.toggle-slider::after');
const checkedThumb = ruleFor(source, '.toggle input:checked + .toggle-slider::after');
const rtlCheckedThumb = ruleFor(
    source,
    '[dir="rtl"] .toggle input:checked + .toggle-slider::after',
);

test('the resting thumb is offset from the inline-start edge', () => {
    assert.match(
        thumb,
        /inset-inline-start:\s*3px\s*;/,
        'the thumb must rest at the inline-start edge so dir=rtl puts it on ' +
        'the right side of the track',
    );
    assert.doesNotMatch(
        thumb,
        /(?:^|[;\s])left:\s*3px/,
        'a physical left offset pins the thumb to the left edge under RTL',
    );
});

test('the checked thumb slides toward the inline end in LTR', () => {
    assert.match(
        checkedThumb,
        /transform:\s*translateX\(18px\)\s*;/,
        'LTR keeps the rightward slide from the inline-start edge',
    );
});

test('the RTL override mirrors the slide', () => {
    assert.match(
        rtlCheckedThumb,
        /transform:\s*translateX\(-18px\)\s*;/,
        'under dir=rtl the checked thumb must travel left, from the right ' +
        'edge toward the inline end',
    );
});

test('the RTL override wins the cascade over the base checked rule', () => {
    assert.ok(
        source.indexOf('[dir="rtl"] .toggle input:checked + .toggle-slider::after') >
        source.indexOf('.toggle input:checked + .toggle-slider::after {'),
        'the mirrored slide must come after the base rule it overrides',
    );
});
